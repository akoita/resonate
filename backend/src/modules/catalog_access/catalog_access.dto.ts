import { IsBoolean, IsIn } from "class-validator";
import { CATALOG_VISIBILITIES, type CatalogVisibility } from "../../db/catalog_scope";

export const CATALOG_ACCESS_DECISIONS = ["approve", "decline", "revoke"] as const;
export type CatalogAccessDecision = (typeof CATALOG_ACCESS_DECISIONS)[number];

export class CatalogAccessDecisionDto {
  @IsIn([...CATALOG_ACCESS_DECISIONS])
  decision!: CatalogAccessDecision;
}

export class ArtistCatalogVisibilityDto {
  @IsIn([...CATALOG_VISIBILITIES])
  visibility!: CatalogVisibility;
}

export class BulkCatalogVisibilityDto {
  @IsIn([...CATALOG_VISIBILITIES])
  visibility!: CatalogVisibility;
}

export class ReleaseOpenToEveryoneDto {
  @IsBoolean()
  open!: boolean;
}
