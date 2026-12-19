import Link from 'next/link';
import Image from 'next/image';
import { db } from '@/src/db';
import { articles, categories } from '@/src/db/schema';
import { eq, desc, ilike, and, count, or, isNotNull, ne } from 'drizzle-orm';
import { Eye, Search, User, ChevronLeft, ChevronRight, Filter } from 'lucide-react';
import { cookies } from 'next/headers';
import LanguageSwitcher from '@/src/components/LanguageSwitcher';
import { dictionaries, getLocalizedField, Locale } from '@/src/lib/i18n';
import { getSession } from '@/src/lib/auth';
import MobileMenu from '@/src/components/MobileMenu';

export const revalidate = 0; // Всегда свежие данные

interface HomePageProps {
  searchParams: Promise<{
    q?: string;
    cat?: string;
    page?: string;
    lang?: string;
  }>;
}

function normalizeLocale(raw?: string | null): Locale {
  if (raw === 'kk' || raw === 'en' || raw === 'ru') return raw;
  return 'ru';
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

function resolveArticleField(
  article: {
    lang: string;
    title: string;
    titleKk?: string | null;
    titleEn?: string | null;
    summary?: string | null;
    summaryKk?: string | null;
    summaryEn?: string | null;
  },
  field: 'title' | 'summary',
  currentLang: Locale
): string {
  const baseValue = article[field] || '';
  if (article.lang === currentLang) {
    return baseValue;
  }
  return getLocalizedField(article, field, currentLang) || baseValue;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const { q, cat, page, lang } = await searchParams;

  // 1. Определение локали (из URL или из Cookies)
  const cookieStore = await cookies();
  const cookieLang = cookieStore.get('NEXT_LOCALE')?.value;
  const currentLang = normalizeLocale(lang || cookieLang);

  const dict = dictionaries[currentLang];

  const searchQuery = q?.trim() || '';
  const selectedCategory = cat?.trim() || '';
  const currentPage = Math.max(1, Number(page) || 1);
  const PAGE_SIZE = 6;
  const session = await getSession();

  const allCategories = await db.select().from(categories);

  let profileHref = '/login';
  if (session) {
    profileHref =
      session.role === 'ADMIN' || session.role === 'EDITOR' ? '/admin' : '/profile';
  }

  // 2. Условия фильтрации с учётом языка
  const langFilter = buildLangFilter(currentLang);
  const conditions = [langFilter];

  if (searchQuery) {
    conditions.push(
      or(
        ilike(articles.title, `%${searchQuery}%`),
        ilike(articles.titleKk, `%${searchQuery}%`),
        ilike(articles.titleEn, `%${searchQuery}%`)
      )!
    );
  }
  if (selectedCategory) {
    conditions.push(eq(articles.categoryId, selectedCategory));
  }

  const whereCondition = and(...conditions);

  // 3. Общее количество новостей для пагинации
  const totalCountResult = await db
    .select({ count: count() })
    .from(articles)
    .where(whereCondition);

  const totalArticles = totalCountResult[0]?.count || 0;
  const totalPages = Math.ceil(totalArticles / PAGE_SIZE) || 1;
  const offset = (currentPage - 1) * PAGE_SIZE;

  // 4. Главная новость (Hero) для выбранного языка
  let heroArticle = null;
  if (!searchQuery && !selectedCategory && currentPage === 1) {
    const heroRows = await db
      .select({
        id: articles.id,
        lang: articles.lang,
        title: articles.title,
        titleKk: articles.titleKk,
        titleEn: articles.titleEn,
        summary: articles.summary,
        summaryKk: articles.summaryKk,
        summaryEn: articles.summaryEn,
        slug: articles.slug,
        imageUrl: articles.imageUrl,
        viewsCount: articles.viewsCount,
        publishedAt: articles.publishedAt,
        categoryId: articles.categoryId,
        categoryName: categories.name,
        categoryNameKk: categories.nameKk,
        categoryNameEn: categories.nameEn,
      })
      .from(articles)
      .leftJoin(categories, eq(articles.categoryId, categories.id))
      .where(and(eq(articles.isHero, true), langFilter))
      .orderBy(desc(articles.publishedAt))
      .limit(1);

    heroArticle = heroRows[0] || null;
  }

  // 5. Основной список новостей
  const mainWhereCondition = heroArticle
    ? and(whereCondition, ne(articles.id, heroArticle.id))
    : whereCondition;

  const mainArticles = await db
    .select({
      id: articles.id,
      lang: articles.lang,
      title: articles.title,
      titleKk: articles.titleKk,
      titleEn: articles.titleEn,
      summary: articles.summary,
      summaryKk: articles.summaryKk,
      summaryEn: articles.summaryEn,
      slug: articles.slug,
      imageUrl: articles.imageUrl,
      viewsCount: articles.viewsCount,
      publishedAt: articles.publishedAt,
      categoryId: articles.categoryId,
      categoryName: categories.name,
      categoryNameKk: categories.nameKk,
      categoryNameEn: categories.nameEn,
    })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .where(mainWhereCondition)
    .orderBy(desc(articles.publishedAt))
    .limit(PAGE_SIZE)
    .offset(offset);

  // 6. Последние новости для правой колонки (в рамках выбранного языка)
  const latestArticles = await db
    .select({
      id: articles.id,
      lang: articles.lang,
      title: articles.title,
      titleKk: articles.titleKk,
      titleEn: articles.titleEn,
      slug: articles.slug,
      viewsCount: articles.viewsCount,
      publishedAt: articles.publishedAt,
      categoryName: categories.name,
      categoryNameKk: categories.nameKk,
      categoryNameEn: categories.nameEn,
    })
    .from(articles)
    .leftJoin(categories, eq(articles.categoryId, categories.id))
    .where(langFilter)
    .orderBy(desc(articles.publishedAt))
    .limit(5);

  const selectedCategoryObj = allCategories.find((c) => c.id === selectedCategory);
  const dateLocale =
    currentLang === 'kk' ? 'kk-KZ' : currentLang === 'en' ? 'en-US' : 'ru-RU';

  return (
    <div id="top" className="min-h-screen bg-gray-50 text-neutral-900 font-sans flex flex-col justify-between">
      <div>
        {/* 🟢 ШАПКА / HEADER */}
        <header className="border-b border-gray-200 sticky top-0 bg-white/95 backdrop-blur z-50">
          <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
            {/* ЛЕВАЯ ЧАСТЬ: Бургер + Логотип */}
            <div className="flex items-center space-x-3">
              <MobileMenu
                categories={allCategories}
                currentLang={currentLang}
                selectedCategory={selectedCategory}
                searchQuery={searchQuery}
              />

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

            {/* НАВИГАЦИЯ ПО КАТЕГОРИЯМ */}
            <nav className="hidden md:flex space-x-6 font-medium text-sm overflow-x-auto">
              <Link
                href={`/?lang=${currentLang}`}
                className={`transition whitespace-nowrap ${
                  !selectedCategory
                    ? 'text-[#0096b1] font-bold border-b-2 border-[#0096b1] pb-1'
                    : 'text-gray-600 hover:text-[#0096b1]'
                }`}
              >
                {dict.all}
              </Link>
              {allCategories.map((c) => {
                const categoryName = getLocalizedField(c, 'name', currentLang);
                return (
                  <Link
                    key={c.id}
                    href={`/?cat=${c.id}&lang=${currentLang}`}
                    className={`transition whitespace-nowrap ${
                      selectedCategory === c.id
                        ? 'text-[#0096b1] font-bold border-b-2 border-[#0096b1] pb-1'
                        : 'text-gray-600 hover:text-[#0096b1]'
                    }`}
                  >
                    {categoryName}
                  </Link>
                );
              })}
            </nav>

            {/* ПРАВАЯ ЧАСТЬ ШАПКИ */}
            <div className="flex items-center space-x-2 sm:space-x-3">
              <form method="GET" action="/" className="relative hidden sm:block">
                <input type="hidden" name="lang" value={currentLang} />
                {selectedCategory && <input type="hidden" name="cat" value={selectedCategory} />}
                <input
                  type="text"
                  name="q"
                  defaultValue={searchQuery}
                  placeholder={dict.searchPlaceholder}
                  className="w-48 lg:w-64 pl-9 pr-3 py-1.5 bg-gray-100 border border-transparent rounded-full text-xs text-gray-900 focus:outline-none focus:bg-white focus:border-[#0096b1]"
                />
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2" />
              </form>

              <div className="hidden sm:block">
                <LanguageSwitcher currentLang={currentLang} />
              </div>

              <Link
                href={profileHref}
                className="p-2 hover:bg-gray-100 rounded-full transition relative group"
                title={session ? `Войти в аккаунт (${session.email})` : 'Войти'}
              >
                <User className="w-5 h-5 text-gray-600" />
                {session && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#0096b1] rounded-full ring-2 ring-white" />
                )}
              </Link>
            </div>
          </div>
        </header>

        {/* 📰 ОСНОВНОЙ КОНТЕНТ */}
        <main className="max-w-7xl mx-auto px-4 py-6">
          {(searchQuery || selectedCategory) && (
            <div className="mb-6 p-4 bg-cyan-50 border border-[#0096b1]/20 rounded-2xl flex items-center justify-between text-sm">
              <div className="flex items-center gap-2 text-gray-800">
                <Filter className="w-4 h-4 text-[#0096b1]" />
                <span>
                  Результаты {searchQuery && <strong>по запросу «{searchQuery}»</strong>}
                  {selectedCategory && (
                    <span>
                      {' '}в категории{' '}
                      <strong>
                        {selectedCategoryObj
                          ? getLocalizedField(selectedCategoryObj, 'name', currentLang)
                          : ''}
                      </strong>
                    </span>
                  )}{' '}
                  (найдено: {totalArticles})
                </span>
              </div>
              <Link href={`/?lang=${currentLang}`} className="text-xs font-bold text-[#0096b1] hover:underline">
                Сбросить фильтры
              </Link>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* СЛЕВА: Hero-новость и сетка карточек */}
            <div className="lg:col-span-8 space-y-6">
              {heroArticle && (() => {
                const heroTitle = resolveArticleField(heroArticle, 'title', currentLang);
                const heroCat = getLocalizedField(
                  {
                    name: heroArticle.categoryName,
                    nameKk: heroArticle.categoryNameKk,
                    nameEn: heroArticle.categoryNameEn,
                  },
                  'name',
                  currentLang
                );

                return (
                  <Link
                    href={`/news/${heroArticle.slug}?lang=${currentLang}`}
                    className="group block relative rounded-2xl overflow-hidden aspect-[16/9] bg-gray-900"
                  >
                    {heroArticle.imageUrl && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={heroArticle.imageUrl}
                        alt={heroTitle}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-500 opacity-80"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent flex flex-col justify-end p-6 md:p-8">
                      <span className="text-xs bg-[#0096b1] text-white font-bold px-2.5 py-1 rounded-md w-fit mb-2 uppercase">
                        {heroCat || dict.heroTag}
                      </span>
                      <h1 className="text-2xl md:text-3xl font-bold text-white leading-tight mb-3 group-hover:text-[#0096b1] transition">
                        {heroTitle}
                      </h1>
                      <div className="flex items-center text-xs text-gray-300 space-x-4">
                        <span>{new Date(heroArticle.publishedAt).toLocaleDateString(dateLocale)}</span>
                        <span className="flex items-center gap-1">
                          <Eye className="w-4 h-4" /> {heroArticle.viewsCount}
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })()}

              {/* СЕТКА НОВОСТЕЙ */}
              {mainArticles.length === 0 ? (
                <div className="p-12 text-center text-gray-400 bg-white rounded-2xl border border-gray-200">
                  По вашему запросу ничего не найдено.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {mainArticles.map((article) => {
                    const title = resolveArticleField(article, 'title', currentLang);
                    const categoryName = getLocalizedField(
                      {
                        name: article.categoryName,
                        nameKk: article.categoryNameKk,
                        nameEn: article.categoryNameEn,
                      },
                      'name',
                      currentLang
                    );

                    return (
                      <Link
                        key={article.id}
                        href={`/news/${article.slug}?lang=${currentLang}`}
                        className="group flex flex-col justify-between bg-white border border-gray-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition"
                      >
                        <div>
                          {article.imageUrl && (
                            <div className="relative aspect-[16/10] rounded-xl overflow-hidden mb-3 bg-gray-100">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={article.imageUrl}
                                alt={title}
                                className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                              />
                            </div>
                          )}
                          <span className="text-[10px] font-bold text-[#0096b1] uppercase tracking-wider">
                            {categoryName}
                          </span>
                          <h2 className="font-bold text-base leading-snug mt-1 group-hover:text-[#0096b1] transition line-clamp-3">
                            {title}
                          </h2>
                        </div>
                        <div className="flex items-center text-xs text-gray-400 mt-4 space-x-3 border-t border-gray-100 pt-3">
                          <span>{new Date(article.publishedAt).toLocaleDateString(dateLocale)}</span>
                          <span className="flex items-center gap-1">
                            <Eye className="w-3.5 h-3.5" /> {article.viewsCount}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}

              {/* ПАГИНАЦИЯ */}
              {totalPages > 1 && (
                <div className="pt-6 flex items-center justify-between text-sm text-gray-600">
                  <span>
                    Страница <strong>{currentPage}</strong> из <strong>{totalPages}</strong>
                  </span>

                  <div className="flex items-center gap-2">
                    <Link
                      href={`/?${new URLSearchParams({
                        ...(searchQuery && { q: searchQuery }),
                        ...(selectedCategory && { cat: selectedCategory }),
                        lang: currentLang,
                        page: String(currentPage - 1),
                      }).toString()}`}
                      className={`px-4 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition flex items-center gap-1 font-semibold ${
                        currentPage <= 1 ? 'pointer-events-none opacity-40' : ''
                      }`}
                    >
                      <ChevronLeft className="w-4 h-4" /> Назад
                    </Link>

                    <Link
                      href={`/?${new URLSearchParams({
                        ...(searchQuery && { q: searchQuery }),
                        ...(selectedCategory && { cat: selectedCategory }),
                        lang: currentLang,
                        page: String(currentPage + 1),
                      }).toString()}`}
                      className={`px-4 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 transition flex items-center gap-1 font-semibold ${
                        currentPage >= totalPages ? 'pointer-events-none opacity-40' : ''
                      }`}
                    >
                      Вперед <ChevronRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* СПРАВА: Баннер + Список последних новостей */}
            <div className="lg:col-span-4 space-y-6">
              <div className="border border-gray-200 rounded-2xl p-4 bg-white shadow-sm flex items-center gap-4">
                <div className="relative w-24 h-16 rounded-lg overflow-hidden flex-shrink-0 bg-gray-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&q=80&w=300"
                    alt="Changan EADO Plus"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1">
                  <h3 className="font-bold text-sm leading-tight">Новый Changan EADO Plus</h3>
                  <p className="text-xs text-gray-500 mt-0.5">за 7 190 000 тенге</p>
                  <span className="text-[10px] text-blue-600 font-semibold uppercase mt-1 inline-block">
                    Реклама
                  </span>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
                <div className="flex border-b border-gray-100 mb-4 pb-2">
                  <button className="font-bold text-sm text-[#0096b1] border-b-2 border-[#0096b1] pb-2 -mb-2.5">
                    {dict.latestNews}
                  </button>
                </div>

                <div className="divide-y divide-gray-100">
                  {latestArticles.map((item) => {
                    const sideTitle = resolveArticleField(item, 'title', currentLang);
                    const sideCat = getLocalizedField(
                      {
                        name: item.categoryName,
                        nameKk: item.categoryNameKk,
                        nameEn: item.categoryNameEn,
                      },
                      'name',
                      currentLang
                    );

                    return (
                      <Link
                        key={item.id}
                        href={`/news/${item.slug}?lang=${currentLang}`}
                        className="py-3 block group"
                      >
                        <h4 className="text-sm font-semibold group-hover:text-[#0096b1] transition leading-snug line-clamp-2">
                          {sideTitle}
                        </h4>
                        <div className="flex items-center text-xs text-gray-400 space-x-3 mt-2">
                          <span className="text-[#0096b1] font-medium">{sideCat}</span>
                          <span>•</span>
                          <span className="flex items-center gap-1">
                            <Eye className="w-3.5 h-3.5" /> {item.viewsCount}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* 🔻 ФУТЕР / FOOTER */}
      <footer className="bg-white border-t border-gray-200 mt-16 text-gray-600 text-sm">
        <div className="max-w-7xl mx-auto px-4 py-12">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
            <div className="space-y-4 md:col-span-1">
              <Link href={`/?lang=${currentLang}`} className="inline-block">
                <Image
                  src="/logo.png"
                  alt="Aqparat.com.kz"
                  width={150}
                  height={38}
                  className="h-8 w-auto object-contain"
                />
              </Link>
              <p className="text-xs text-gray-500 leading-relaxed">
                {currentLang === 'kk'
                  ? 'Қазақстан мен әлемнің жедел жаңалықтары. Күн сайынғы сараптамалар, эксклюзивтер және маңызды оқиғалар.'
                  : currentLang === 'en'
                  ? 'Breaking news of Kazakhstan and the world. Analytics, exclusives, and major events every day.'
                  : 'Оперативные новости Казахстана и мира. Аналитика, эксклюзивы и актуальные события каждый день.'}
              </p>
            </div>

            <div className="space-y-3 md:col-span-2">
              <h4 className="font-bold text-gray-900 text-xs uppercase tracking-wider">
                {currentLang === 'kk' ? 'Санаттар' : currentLang === 'en' ? 'Categories' : 'Категории'}
              </h4>
              <ul className="grid grid-cols-2 gap-2 text-xs">
                <li>
                  <Link href={`/?lang=${currentLang}`} className="hover:text-[#0096b1] transition">
                    {dict.all}
                  </Link>
                </li>
                {allCategories.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/?cat=${c.id}&lang=${currentLang}`}
                      className="hover:text-[#0096b1] transition"
                    >
                      {getLocalizedField(c, 'name', currentLang)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-3 md:col-span-1">
              <h4 className="font-bold text-gray-900 text-xs uppercase tracking-wider">
                {currentLang === 'kk' ? 'Ақпарат' : currentLang === 'en' ? 'Information' : 'Информация'}
              </h4>
              <ul className="space-y-2 text-xs">
                <li>
                  <Link href={`/page/about?lang=${currentLang}`} className="hover:text-[#0096b1] transition">
                    {currentLang === 'kk' ? 'Жоба туралы' : currentLang === 'en' ? 'About project' : 'О проекте'}
                  </Link>
                </li>
                <li>
                  <Link href={`/page/team?lang=${currentLang}`} className="hover:text-[#0096b1] transition">
                    {currentLang === 'kk' ? 'Редакция' : currentLang === 'en' ? 'Newsroom' : 'Редакция'}
                  </Link>
                </li>
                <li>
                  <Link href={`/page/contacts?lang=${currentLang}`} className="hover:text-[#0096b1] transition">
                    {currentLang === 'kk' ? 'Байланыс' : currentLang === 'en' ? 'Contacts' : 'Контакты'}
                  </Link>
                </li>
                <li>
                  <Link href={`/login?lang=${currentLang}`} className="hover:text-[#0096b1] transition">
                    {currentLang === 'kk' ? 'Кіру / Тіркелу' : currentLang === 'en' ? 'Login / Register' : 'Вход / Регистрация'}
                  </Link>
                </li>
                <li>
                  <a href="#top" className="hover:text-[#0096b1] transition">
                    {currentLang === 'kk' ? 'Жоғарыға ↑' : currentLang === 'en' ? 'Back to top ↑' : 'Наверх страницы ↑'}
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-6 flex flex-col sm:flex-row items-center justify-between text-xs text-gray-400">
            <p>
              © {new Date().getFullYear()} Aqparat.com.kz.{' '}
              {currentLang === 'kk'
                ? 'Барлық құқықтар қорғалған.'
                : currentLang === 'en'
                ? 'All rights reserved.'
                : 'Все права защищены.'}
            </p>
            <p className="mt-2 sm:mt-0">
              {currentLang === 'kk'
                ? 'Ақпараттық портал'
                : currentLang === 'en'
                ? 'Information Portal'
                : 'Информационный портал'}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}