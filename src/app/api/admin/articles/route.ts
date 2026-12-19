import { NextResponse } from 'next/server';
import { db } from '@/src/db';
import { articles } from '@/src/db/schema';
import { and, eq } from 'drizzle-orm';
import { getSession } from '@/src/lib/auth';

const VALID_LANGS = ['ru', 'kk', 'en'] as const;
type ArticleLang = (typeof VALID_LANGS)[number];

function slugify(text: string): string {
  const ru: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
    з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts',
    ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
    ә: 'a', ғ: 'g', қ: 'q', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', h: 'h', і: 'i',
  };

  return text
    .toLowerCase()
    .split('')
    .map((char) => ru[char] || char)
    .join('')
    .replace(/[^a-z0-9 -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export async function POST(req: Request) {
  try {
    const session = await getSession();

    if (!session || (session.role !== 'ADMIN' && session.role !== 'EDITOR')) {
      return NextResponse.json({ error: 'Доступ запрещен' }, { status: 403 });
    }

    const {
      lang = 'ru',
      title,
      content,
      summary,
      categoryId,
      imageUrl,
      imageSource,
      isHero,
    } = await req.json();

    const articleLang: ArticleLang = VALID_LANGS.includes(lang) ? lang : 'ru';

    if (!title?.trim() || !content?.trim() || !summary?.trim()) {
      return NextResponse.json(
        { error: 'Заполните заголовок, краткое описание и текст статьи' },
        { status: 400 }
      );
    }

    if (!categoryId) {
      return NextResponse.json(
        { error: 'Выберите категорию новости' },
        { status: 400 }
      );
    }

    let slug = slugify(title);
    if (!slug) slug = `article-${Date.now()}`;

    const existingArticle = await db.query.articles.findFirst({
      where: eq(articles.slug, slug),
    });

    if (existingArticle) {
      slug = `${slug}-${Date.now().toString().slice(-4)}`;
    }

    // Сбрасываем Hero только в рамках выбранного языка
    if (isHero) {
      await db
        .update(articles)
        .set({ isHero: false })
        .where(and(eq(articles.isHero, true), eq(articles.lang, articleLang)));
    }

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    const trimmedSummary = summary.trim();
    const trimmedSource = imageSource ? imageSource.trim() : null;

    const [newArticle] = await db
      .insert(articles)
      .values({
        lang: articleLang,
        title: trimmedTitle,
        content: trimmedContent,
        summary: trimmedSummary,
        // Дублируем в legacy-колонки для совместимости, пока не удалены из схемы
        titleKk: articleLang === 'kk' ? trimmedTitle : null,
        contentKk: articleLang === 'kk' ? trimmedContent : null,
        summaryKk: articleLang === 'kk' ? trimmedSummary : null,
        titleEn: articleLang === 'en' ? trimmedTitle : null,
        contentEn: articleLang === 'en' ? trimmedContent : null,
        summaryEn: articleLang === 'en' ? trimmedSummary : null,
        slug,
        imageUrl: imageUrl || null,
        imageSource: trimmedSource,
        imageSourceKk: articleLang === 'kk' ? trimmedSource : null,
        imageSourceEn: articleLang === 'en' ? trimmedSource : null,
        categoryId,
        isHero: Boolean(isHero),
        authorId: (session as any).id || (session as any).userId,
      })
      .returning();

    return NextResponse.json({ success: true, article: newArticle });
  } catch (err) {
    console.error('Create article error:', err);
    return NextResponse.json({ error: 'Внутренняя ошибка сервера' }, { status: 500 });
  }
}