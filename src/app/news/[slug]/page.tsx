import { notFound } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import type { Metadata } from 'next';
import { db } from '@/src/db';
import { articles, categories, comments, users } from '@/src/db/schema';
import { eq, sql, desc, ne, and, or, isNotNull } from 'drizzle-orm';
import { Eye, ArrowLeft, Calendar, Search, User, MessageSquare, LogIn, Camera, PenTool } from 'lucide-react';
import { getSession } from '@/src/lib/auth';
import { cookies } from 'next/headers';
import ShareButtons from '@/src/components/ShareButtons';
import CommentForm from '@/src/components/CommentForm';
import CommentItem, { CommentType } from '@/src/components/CommentItem';
import LanguageSwitcher from '@/src/components/LanguageSwitcher';
import { dictionaries, getLocalizedField, Locale } from '@/src/lib/i18n';
import CommentListWrapper from '@/src/components/CommentListWrapper';

export const revalidate = 0;

interface NewsPageProps {
  params: Promise<{
    slug: string;
  }>;
  searchParams: Promise<{
    lang?: string;
  }>;
}

function normalizeLocale(raw?: string | null): Locale {
  if (raw === 'kk' || raw === 'en' || raw === 'ru') return raw;
  return 'ru';
}

function resolveArticleField(
  article: {
    lang: string;
    title: string;
    titleKk?: string | null;
    titleEn?: string | null;
    summary?: string | null;
    summaryKk?: string | null;
    summaryEn?: string | null;
    content?: string | null;
    contentKk?: string | null;
    contentEn?: string | null;
  },
  field: 'title' | 'summary' | 'content',
  currentLang: Locale
): string {
  const baseValue = article[field] || '';
  if (article.lang === currentLang) {
    return baseValue;
  }
  const localized = getLocalizedField(article, field, currentLang);
  return localized || baseValue;
}

function buildLangFilter(currentLang: Locale) {
  if (currentLang === 'kk') {
    return or(
      eq(articles.lang, 'kk'),
      and(eq(articles.lang, 'ru'), isNotNull(articles.titleKk))
    );
  }
  if (currentLang === 'en') {
    return or(
      eq(articles.lang, 'en'),
      and(eq(articles.lang, 'ru'), isNotNull(articles.titleEn))
    );
  }
  return eq(articles.lang, 'ru');
}

// 🔍 Динамические мета-теги для SEO и превью в соцсетях
export async function generateMetadata({
  params,
  searchParams,
}: NewsPageProps): Promise<Metadata> {
  const { slug } = await params;
  const { lang } = await searchParams;
  const currentLang = normalizeLocale(lang);

  const articleRows = await db
    .select({
      lang: articles.lang,
      title: articles.title,
      titleKk: articles.titleKk,
      titleEn: articles.titleEn,
      summary: articles.summary,
      summaryKk: articles.summaryKk,
      summaryEn: articles.summaryEn,
      imageUrl: articles.imageUrl,
    })
    .from(articles)
    .where(eq(articles.slug, slug))
    .limit(1);

  const article = articleRows[0];

  if (!article) {
    return {
      title: 'Новость не найдена | Aqparat.com.kz',
    };
  }

  const title = resolveArticleField(article, 'title', currentLang);
  const description =
    resolveArticleField(article, 'summary', currentLang) ||
    'Оперативная новость на Aqparat.com.kz';

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'article',
      images: article.imageUrl ? [article.imageUrl] : [],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: article.imageUrl ? [article.imageUrl] : [],
    },
  };
}

export default async function NewsDetailPage({ params, searchParams }: NewsPageProps) {
  const { slug } = await params;
  const { lang } = await searchParams;
  const session = await getSession();

  const cookieStore = await cookies();
  const cookieLang = cookieStore.get('NEXT_LOCALE')?.value;
  const currentLang = normalizeLocale(lang || cookieLang);

  const dict = dictionaries[currentLang];

  // 1. Ищем статью + автора + локализованные источники фото
  const articleRows = await db
    .select({
      id: articles.id,
      lang: articles.lang,
      title: articles.title,
      titleKk: articles.titleKk,
      titleEn: articles.titleEn,
      summary: articles.summary,
      summaryKk: articles.summaryKk,
      summaryEn: articles.summaryEn,
      content: articles.content,
      contentKk: articles.contentKk,
      contentEn: articles.contentEn,
      imageUrl: articles.imageUrl,
      imageSource: articles.imageSource,
      imageSourceKk: articles.imageSourceKk,
      imageSourceEn: articles.imageSourceEn,
      viewsCount: articles.viewsCount,
      publishedAt: articles.publishedAt,
      categoryId: articles.categoryId,
      categoryName: categories.name,
      categoryNameKk: categories.nameKk,
      categoryNameEn: categories.nameEn,
      authorName: users.name,
    })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .leftJoin(users, eq(articles.authorId, users.id))
    .where(eq(articles.slug, slug))
    .limit(1);

  const article = articleRows[0];

  if (!article) {
    notFound();
  }

  const title = resolveArticleField(article, 'title', currentLang);
  const summary = resolveArticleField(article, 'summary', currentLang);
  const content = resolveArticleField(article, 'content', currentLang);
  const categoryName = getLocalizedField(
    { name: article.categoryName, nameKk: article.categoryNameKk, nameEn: article.categoryNameEn },
    'name',
    currentLang
  );
  const imageSource =
    article.lang === currentLang
      ? article.imageSource
      : currentLang === 'kk'
      ? article.imageSourceKk || article.imageSource
      : currentLang === 'en'
      ? article.imageSourceEn || article.imageSource
      : article.imageSource;

  // 2. Инкрементируем счётчик просмотров
  await db
    .update(articles)
    .set({ viewsCount: sql`${articles.viewsCount} + 1` })
    .where(eq(articles.id, article.id));

  const allCategories = await db.select().from(categories);

  const rawComments = await db
    .select({
      id: comments.id,
      text: comments.text,
      createdAt: comments.createdAt,
      parentId: comments.parentId,
      userName: users.name,
      userEmail: users.email,
    })
    .from(comments)
    .leftJoin(users, eq(comments.userId, users.id))
    .where(eq(comments.articleId, article.id))
    .orderBy(desc(comments.createdAt));

  const commentMap = new Map<string, CommentType>();
  const rootComments: CommentType[] = [];

  rawComments.forEach((c) => {
    commentMap.set(c.id, {
      id: c.id,
      text: c.text,
      createdAt: c.createdAt,
      userName: c.userName || c.userEmail || 'Пользователь',
      parentId: c.parentId,
      replies: [],
    });
  });

  rawComments.forEach((c) => {
    const item = commentMap.get(c.id)!;
    if (c.parentId && commentMap.has(c.parentId)) {
      commentMap.get(c.parentId)!.replies!.unshift(item);
    } else {
      rootComments.push(item);
    }
  });

  const relatedConditions = [ne(articles.id, article.id), buildLangFilter(currentLang)];
  if (article.categoryId) {
    relatedConditions.push(eq(articles.categoryId, article.categoryId));
  }

  const relatedArticles = await db
    .select({
      id: articles.id,
      lang: articles.lang,
      title: articles.title,
      titleKk: articles.titleKk,
      titleEn: articles.titleEn,
      slug: articles.slug,
      imageUrl: articles.imageUrl,
      viewsCount: articles.viewsCount,
      publishedAt: articles.publishedAt,
      categoryName: categories.name,
      categoryNameKk: categories.nameKk,
      categoryNameEn: categories.nameEn,
    })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .where(and(...relatedConditions))
    .orderBy(desc(articles.publishedAt))
    .limit(3);

  const isAdmin = session?.role === 'ADMIN' || session?.role === 'EDITOR';

  return (
    <div className="min-h-screen bg-white text-neutral-900 font-sans">
      <header className="border-b border-gray-200 sticky top-0 bg-white/95 backdrop-blur z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center space-x-6">
            <Link href={`/?lang=${currentLang}`} className="flex items-center space-x-3 flex-shrink-0">
              <Image
                src="/logo.png"
                alt="Aqparat.com.kz"
                width={160}
                height={40}
                className="h-9 w-auto object-contain"
                priority
              />
            </Link>
          </div>

          <nav className="hidden md:flex space-x-6 font-medium text-sm overflow-x-auto">
            <Link href={`/?lang=${currentLang}`} className="text-gray-600 hover:text-[#0096b1] transition">
              {dict.all}
            </Link>
            {allCategories.map((c) => {
              const catName = getLocalizedField(c, 'name', currentLang);
              return (
                <Link
                  key={c.id}
                  href={`/?cat=${c.id}&lang=${currentLang}`}
                  className={`transition whitespace-nowrap ${
                    article.categoryId === c.id
                      ? 'text-[#0096b1] font-bold border-b-2 border-[#0096b1] pb-1'
                      : 'text-gray-600 hover:text-[#0096b1]'
                  }`}
                >
                  {catName}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center space-x-3">
            <form method="GET" action="/" className="relative hidden sm:block">
              <input type="hidden" name="lang" value={currentLang} />
              <input
                type="text"
                name="q"
                placeholder={dict.searchPlaceholder}
                className="w-48 lg:w-64 pl-9 pr-3 py-1.5 bg-gray-100 border border-transparent rounded-full text-xs text-gray-900 focus:outline-none focus:bg-white focus:border-[#0096b1]"
              />
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2" />
            </form>

            <LanguageSwitcher currentLang={currentLang} />

            <Link href="/login" className="p-2 hover:bg-gray-100 rounded-full">
              <User className="w-5 h-5 text-gray-600" />
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8">
        <Link
          href={`/?lang=${currentLang}`}
          className="inline-flex items-center gap-2 text-xs font-bold text-gray-500 hover:text-[#0096b1] mb-6 transition"
        >
          <ArrowLeft className="w-4 h-4" /> {dict.all}
        </Link>

        <article className="space-y-6">
          <div className="flex items-center gap-3 text-xs flex-wrap">
            <span className="bg-cyan-50 text-[#0096b1] border border-[#0096b1]/20 font-bold px-3 py-1 rounded-full uppercase">
              {categoryName || 'Новость'}
            </span>
            <span className="flex items-center gap-1 text-gray-400">
              <Calendar className="w-3.5 h-3.5" />
              {new Date(article.publishedAt).toLocaleDateString(
                currentLang === 'kk' ? 'kk-KZ' : currentLang === 'en' ? 'en-US' : 'ru-RU',
                {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                }
              )}
            </span>
            <span className="flex items-center gap-1 text-gray-400">
              <Eye className="w-3.5 h-3.5" /> {article.viewsCount + 1}
            </span>
          </div>

          <h1 className="text-3xl md:text-4xl font-extrabold text-gray-900 leading-tight">
            {title}
          </h1>

          {summary && (
            <p className="text-lg font-medium text-gray-600 border-l-4 border-[#0096b1] pl-4 py-1 italic bg-gray-50 rounded-r-xl">
              {summary}
            </p>
          )}

          {article.imageUrl && (
            <div className="space-y-2 my-6">
              <div className="relative w-full aspect-[16/9] rounded-2xl overflow-hidden bg-gray-100 shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={article.imageUrl}
                  alt={title}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs text-gray-500 px-1 gap-2">
                {imageSource && (
                  <div className="flex items-center gap-1.5 italic">
                    <Camera className="w-3.5 h-3.5 text-[#0096b1]" />
                    <span>Фото: {imageSource}</span>
                  </div>
                )}

                {article.authorName && (
                  <div className="flex items-center gap-1.5 font-medium text-gray-700 ml-auto">
                    <PenTool className="w-3.5 h-3.5 text-[#0096b1]" />
                    <span>Автор: {article.authorName}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <div
            className="text-gray-800 text-base md:text-lg leading-relaxed space-y-4 pt-2 [&>img]:rounded-2xl [&>img]:my-6 [&>img]:shadow-sm [&>blockquote]:border-l-4 [&>blockquote]:border-[#0096b1] [&>blockquote]:pl-4 [&>blockquote]:py-2 [&>blockquote]:italic [&>blockquote]:bg-gray-50 [&>blockquote]:rounded-r-xl"
            dangerouslySetInnerHTML={{ __html: content }}
          />

          <ShareButtons title={title} />
        </article>

        <section className="mt-12 pt-8 border-t border-gray-200">
          <div className="flex items-center gap-2 mb-6">
            <MessageSquare className="w-5 h-5 text-[#0096b1]" />
            <h3 className="text-xl font-bold text-gray-900">
              {dict.comments} ({rawComments.length})
            </h3>
          </div>

          {session ? (
            <CommentForm articleId={article.id} />
          ) : (
            <div className="bg-gradient-to-r from-cyan-50 to-blue-50 border border-[#0096b1]/20 rounded-2xl p-6 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h4 className="font-bold text-gray-900 text-base">{dict.wantComment}</h4>
                <p className="text-xs text-gray-600 mt-1">{dict.loginPrompt}</p>
              </div>
              <div className="flex items-center gap-3 flex-shrink-0">
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 bg-[#0096b1] hover:bg-[#007b92] text-white font-bold text-xs px-4 py-2.5 rounded-xl transition shadow-sm"
                >
                  <LogIn className="w-4 h-4" /> {dict.login}
                </Link>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-1.5 bg-white hover:bg-gray-100 text-gray-800 font-bold text-xs px-4 py-2.5 rounded-xl transition border border-gray-300"
                >
                  {dict.register}
                </Link>
              </div>
            </div>
          )}

          {rootComments.length > 0 ? (
            <CommentListWrapper
              rootComments={rootComments}
              articleId={article.id}
              isAdmin={isAdmin}
              isAuthenticated={Boolean(session)}
            />
          ) : (
            <p className="text-sm text-gray-500 italic text-center py-6 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
              {dict.noComments}
            </p>
          )}
        </section>

        {relatedArticles.length > 0 && (
          <section className="mt-16 pt-8 border-t border-gray-200">
            <h3 className="text-xl font-bold text-gray-900 mb-6">{dict.readAlso}</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {relatedArticles.map((item) => {
                const relTitle = resolveArticleField(item, 'title', currentLang);
                const relCat = getLocalizedField(
                  { name: item.categoryName, nameKk: item.categoryNameKk, nameEn: item.categoryNameEn },
                  'name',
                  currentLang
                );

                return (
                  <Link
                    key={item.id}
                    href={`/news/${item.slug}?lang=${currentLang}`}
                    className="group block bg-white border border-gray-100 rounded-2xl p-4 shadow-sm hover:shadow-md transition"
                  >
                    {item.imageUrl && (
                      <div className="relative aspect-[16/10] rounded-xl overflow-hidden mb-3 bg-gray-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.imageUrl}
                          alt={relTitle}
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        />
                      </div>
                    )}
                    <span className="text-[10px] font-bold text-[#0096b1] uppercase">
                      {relCat}
                    </span>
                    <h4 className="font-bold text-sm leading-snug mt-1 group-hover:text-[#0096b1] transition line-clamp-2">
                      {relTitle}
                    </h4>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}