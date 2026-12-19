import { NextResponse } from 'next/server';
import { db } from '@/src/db';
import { articles } from '@/src/db/schema';
import { and, eq } from 'drizzle-orm';
import { getSession } from '@/src/lib/auth';

const VALID_LANGS = ['ru', 'kk', 'en'] as const;
type ArticleLang = (typeof VALID_LANGS)[number];

// 1. Получение статьи
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const article = await db.query.articles.findFirst({
      where: eq(articles.id, id),
    });

    if (!article) {
      return NextResponse.json({ error: 'Статья не найдена' }, { status: 404 });
    }

    return NextResponse.json({ article });
  } catch (err) {
    console.error('Fetch article error:', err);
    return NextResponse.json({ error: 'Ошибка сервера' }, { status: 500 });
  }
}

// 2. Обновление статьи (PUT)
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session || (session.role !== 'ADMIN' && session.role !== 'EDITOR')) {
      return NextResponse.json({ error: 'Доступ запрещен' }, { status: 403 });
    }

    const { id } = await params;
    const { lang, title, content, summary, categoryId, imageUrl, imageSource, isHero } =
      await req.json();

    if (!title?.trim() || !content?.trim() || !categoryId) {
      return NextResponse.json({ error: 'Заполните обязательные поля' }, { status: 400 });
    }

    const currentArticle = await db.query.articles.findFirst({
      where: eq(articles.id, id),
    });

    if (!currentArticle) {
      return NextResponse.json({ error: 'Статья не найдена' }, { status: 404 });
    }

    const nextLang: ArticleLang = VALID_LANGS.includes(lang)
      ? lang
      : (VALID_LANGS.includes(currentArticle.lang as ArticleLang)
          ? (currentArticle.lang as ArticleLang)
          : 'ru');

    if (isHero) {
      await db
        .update(articles)
        .set({ isHero: false })
        .where(and(eq(articles.isHero, true), eq(articles.lang, nextLang)));
    }

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    const trimmedSummary = summary ? summary.trim() : null;
    const trimmedSource = imageSource !== undefined ? (imageSource?.trim() || null) : currentArticle.imageSource;

    const [updatedArticle] = await db
      .update(articles)
      .set({
        lang: nextLang,
        title: trimmedTitle,
        content: trimmedContent,
        summary: trimmedSummary,
        imageUrl: imageUrl || null,
        imageSource: trimmedSource,
        categoryId,
        isHero: Boolean(isHero),
      })
      .where(eq(articles.id, id))
      .returning();

    return NextResponse.json({ success: true, article: updatedArticle });
  } catch (err) {
    console.error('Update error:', err);
    return NextResponse.json({ error: 'Ошибка при обновлении статьи' }, { status: 500 });
  }
}

// 3. Удаление статьи (DELETE)
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getSession();
    if (!session || (session.role !== 'ADMIN' && session.role !== 'EDITOR')) {
      return NextResponse.json({ error: 'Доступ запрещен' }, { status: 403 });
    }

    const { id } = await params;
    await db.delete(articles).where(eq(articles.id, id));

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('Delete error:', err);
    return NextResponse.json({ error: 'Ошибка при удалении статьи' }, { status: 500 });
  }
}