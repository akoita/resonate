import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import {
  buildDescriptorCoverageReport,
  type DescriptorCoverageReport,
  type DescriptorCoverageRow,
} from "./descriptor_coverage";

const PAGE_SIZE = 1000;

/**
 * Loads the catalog genre coverage report (#2777) for the admin route. Reads
 * every playable track (the same filter the AI DJ picks from) in pages, with
 * only its release source and stored families.
 */
@Injectable()
export class DescriptorCoverageService {
  async report(scope?: Prisma.TrackWhereInput): Promise<DescriptorCoverageReport> {
    const where: Prisma.TrackWhereInput = scope ? { AND: [PLAYABLE_TRACK_WHERE, scope] } : PLAYABLE_TRACK_WHERE;
    const rows: DescriptorCoverageRow[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await prisma.track.findMany({
        where,
        orderBy: { id: "asc" },
        take: PAGE_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true,
          release: { select: { rightsSourceType: true } },
          descriptor: { select: { families: true } },
        },
      });
      for (const track of page) {
        rows.push({ source: track.release?.rightsSourceType ?? null, families: track.descriptor?.families ?? null });
      }
      if (page.length < PAGE_SIZE) break;
      cursor = page[page.length - 1].id;
    }
    return buildDescriptorCoverageReport(rows);
  }
}
