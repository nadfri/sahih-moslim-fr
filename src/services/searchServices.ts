/*  🕋 بِسْمِ ٱللَّٰهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ 🕋*/

import prisma from "@/prisma/prisma";
import { HadithType } from "@/src/types/types";
import { searchCache } from "./searchCache";

/**
 * PostgreSQL substring search services.
 *
 * The database migration enables pg_trgm indexes on the hadith text columns.
 * This keeps the existing ILIKE substring semantics while allowing PostgreSQL
 * to use GIN trigram indexes instead of scanning every hadith row.
 */

export type SearchResult = {
  id: string;
  numero: number;
  matn_fr: string;
  matn_ar: string;
  matn_en: string;
  chapter: {
    id: string;
    name_fr: string;
    name_ar: string | null;
    name_en: string | null;
    slug: string;
    index: number;
  };
};

type HadithWithChapter = {
  id: string;
  numero: number;
  matn_fr: string;
  matn_ar: string;
  matn_en: string;
  chapter_id: string;
  chapter_name_fr: string;
  chapter_name_ar: string | null;
  chapter_name_en: string | null;
  chapter_slug: string;
  chapter_index: number;
};

// Search only in Hadith content based on locale preferences
export async function searchHadithsCombined(
  query: string,
  locale: string = "fr",
  limit = 50
): Promise<SearchResult[]> {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) return [];

  const cachedResults = searchCache.get(normalizedQuery, locale, limit);
  if (cachedResults) {
    return cachedResults;
  }

  try {
    let hadiths: HadithWithChapter[];

    // Keep the current substring-search behaviour, but use Prisma's tagged
    // $queryRaw so the user input and limit are always sent as parameters.
    // pg_trgm can accelerate the ILIKE '%query%' predicates through the GIN
    // indexes created by the migration in prisma/migrations.
    if (locale === "ar") {
      hadiths = await prisma.$queryRaw<HadithWithChapter[]>`
        SELECT
          h.id,
          h.numero,
          h.matn_ar,
          '' AS matn_fr,
          '' AS matn_en,
          c.id AS chapter_id,
          c."name_ar" AS chapter_name_ar,
          c."name_fr" AS chapter_name_fr,
          c."name_en" AS chapter_name_en,
          c.slug AS chapter_slug,
          c."index" AS chapter_index
        FROM "Hadith" h
        JOIN "Chapter" c ON h."chapterId" = c.id
        WHERE h.matn_ar ILIKE '%' || ${normalizedQuery} || '%'
        ORDER BY h.numero ASC
        LIMIT ${limit}
      `;
    } else if (locale === "en") {
      hadiths = await prisma.$queryRaw<HadithWithChapter[]>`
        SELECT
          h.id,
          h.numero,
          h.matn_ar,
          h.matn_en,
          '' AS matn_fr,
          c.id AS chapter_id,
          c."name_ar" AS chapter_name_ar,
          c."name_fr" AS chapter_name_fr,
          c."name_en" AS chapter_name_en,
          c.slug AS chapter_slug,
          c."index" AS chapter_index
        FROM "Hadith" h
        JOIN "Chapter" c ON h."chapterId" = c.id
        WHERE (
          h.matn_ar ILIKE '%' || ${normalizedQuery} || '%'
          OR h.matn_en ILIKE '%' || ${normalizedQuery} || '%'
        )
        ORDER BY h.numero ASC
        LIMIT ${limit}
      `;
    } else {
      hadiths = await prisma.$queryRaw<HadithWithChapter[]>`
        SELECT
          h.id,
          h.numero,
          h.matn_ar,
          h.matn_fr,
          '' AS matn_en,
          c.id AS chapter_id,
          c."name_ar" AS chapter_name_ar,
          c."name_fr" AS chapter_name_fr,
          c."name_en" AS chapter_name_en,
          c.slug AS chapter_slug,
          c."index" AS chapter_index
        FROM "Hadith" h
        JOIN "Chapter" c ON h."chapterId" = c.id
        WHERE (
          h.matn_ar ILIKE '%' || ${normalizedQuery} || '%'
          OR h.matn_fr ILIKE '%' || ${normalizedQuery} || '%'
        )
        ORDER BY h.numero ASC
        LIMIT ${limit}
      `;
    }

    const results: SearchResult[] = hadiths.map((hadith) => ({
      id: hadith.id,
      numero: hadith.numero,
      matn_fr: hadith.matn_fr,
      matn_ar: hadith.matn_ar,
      matn_en: hadith.matn_en || "",
      chapter: {
        id: hadith.chapter_id,
        name_fr: hadith.chapter_name_fr,
        name_ar: hadith.chapter_name_ar,
        name_en: hadith.chapter_name_en,
        slug: hadith.chapter_slug,
        index: hadith.chapter_index || 0,
      },
    }));

    searchCache.set(normalizedQuery, locale, limit, results);
    return results;
  } catch (error) {
    console.error("Error in searchHadithsCombined:", error);
    return [];
  }
}

// Optimized search by sahabas with pagination
export async function searchHadithsBySahabas(
  sahabaNames: string[],
  offset = 0,
  limit = 20
): Promise<HadithType[]> {
  if (sahabaNames.length === 0) return [];

  try {
    const hadiths = await prisma.hadith.findMany({
      where: {
        mentionedSahabas: {
          some: {
            name_fr: {
              in: sahabaNames,
            },
          },
        },
      },
      include: {
        chapter: {
          select: {
            id: true,
            index: true,
            slug: true,
            name_fr: true,
            name_ar: true,
            name_en: true,
          },
        },
        mentionedSahabas: {
          select: {
            id: true,
            slug: true,
            name_fr: true,
            name_ar: true,
            name_en: true,
          },
        },
        hadithTransmitters: {
          include: {
            transmitter: {
              select: {
                id: true,
                slug: true,
                name_fr: true,
                name_ar: true,
                name_en: true,
              },
            },
          },
          orderBy: {
            order: "asc",
          },
        },
      },
      orderBy: { numero: "asc" },
      skip: offset,
      take: limit,
    });

    // Filter to ensure ALL sahabas are mentioned (if required)
    const filteredHadiths = hadiths.filter((hadith) => {
      const hadithSahabaNames = hadith.mentionedSahabas.map(
        (s: { name_fr: string }) => s.name_fr
      );
      return sahabaNames.every((sahaba) => hadithSahabaNames.includes(sahaba));
    });

    return filteredHadiths.map((hadith) => ({
      id: hadith.id ?? "",
      numero: hadith.numero ?? 0,
      matn_fr: hadith.matn_fr ?? "",
      matn_ar: hadith.matn_ar ?? "",
      chapter: {
        id: hadith.chapter?.id ?? "",
        name_fr: hadith.chapter?.name_fr ?? "",
        name_ar: hadith.chapter?.name_ar ?? "",
        name_en: hadith.chapter?.name_en ?? "",
        slug: hadith.chapter?.slug ?? "",
        index: hadith.chapter?.index ?? 0,
      },
      mentionedSahabas:
        hadith.mentionedSahabas?.map((s) => ({
          id: s.id ?? "",
          slug: s.slug ?? "",
          name_fr: s.name_fr ?? "",
          name_ar: s.name_ar ?? "",
          name_en: s.name_en ?? "",
        })) ?? [],
      isnadTransmitters:
        hadith.hadithTransmitters?.map((ht) => ({
          id: ht.transmitter?.id ?? "",
          slug: ht.transmitter?.slug ?? "",
          name_fr: ht.transmitter?.name_fr ?? "",
          name_ar: ht.transmitter?.name_ar ?? "",
          name_en: ht.transmitter?.name_en ?? "",
        })) ?? [],
    }));
  } catch (error) {
    console.error("Error in searchHadithsBySahabas:", error);
    return [];
  }
}

// Optimized search by transmitters with pagination
export async function searchHadithsByTransmitters(
  transmitterNames: string[],
  offset = 0,
  limit = 20
): Promise<HadithType[]> {
  if (transmitterNames.length === 0) return [];

  try {
    const hadiths = await prisma.hadith.findMany({
      where: {
        hadithTransmitters: {
          some: {
            transmitter: {
              name_fr: {
                in: transmitterNames,
              },
            },
          },
        },
      },
      include: {
        chapter: {
          select: {
            id: true,
            index: true,
            slug: true,
            name_fr: true,
            name_ar: true,
            name_en: true,
          },
        },
        mentionedSahabas: {
          select: {
            id: true,
            slug: true,
            name_fr: true,
            name_ar: true,
            name_en: true,
          },
        },
        hadithTransmitters: {
          include: {
            transmitter: {
              select: {
                id: true,
                slug: true,
                name_fr: true,
                name_ar: true,
                name_en: true,
              },
            },
          },
          orderBy: {
            order: "asc",
          },
        },
      },
      orderBy: { numero: "asc" },
      skip: offset,
      take: limit,
    });

    // Filter to ensure ALL transmitters are in the chain (if required)
    const filteredHadiths = hadiths.filter((hadith) => {
      const hadithTransmitterNames = hadith.hadithTransmitters.map(
        (ht: { transmitter: { name_fr: string } }) => ht.transmitter.name_fr
      );
      return transmitterNames.every((transmitter) =>
        hadithTransmitterNames.includes(transmitter)
      );
    });

    return filteredHadiths.map((hadith) => ({
      id: hadith.id ?? "",
      numero: hadith.numero ?? 0,
      matn_fr: hadith.matn_fr ?? "",
      matn_ar: hadith.matn_ar ?? "",
      chapter: {
        id: hadith.chapter?.id ?? "",
        name_fr: hadith.chapter?.name_fr ?? "",
        name_ar: hadith.chapter?.name_ar ?? "",
        name_en: hadith.chapter?.name_en ?? "",
        slug: hadith.chapter?.slug ?? "",
        index: hadith.chapter?.index ?? 0,
      },
      mentionedSahabas:
        hadith.mentionedSahabas?.map((s) => ({
          id: s.id ?? "",
          slug: s.slug ?? "",
          name_fr: s.name_fr ?? "",
          name_ar: s.name_ar ?? "",
          name_en: s.name_en ?? "",
        })) ?? [],
      isnadTransmitters:
        hadith.hadithTransmitters?.map((ht) => ({
          id: ht.transmitter?.id ?? "",
          slug: ht.transmitter?.slug ?? "",
          name_fr: ht.transmitter?.name_fr ?? "",
          name_ar: ht.transmitter?.name_ar ?? "",
          name_en: ht.transmitter?.name_en ?? "",
        })) ?? [],
    }));
  } catch (error) {
    console.error("Error in searchHadithsByTransmitters:", error);
    return [];
  }
}
