import { Prisma } from "@prisma/client";
import { PRISMA_DATAMODEL_MODELS } from "../db/generated/prisma_datamodel";

// #413: `prisma generate` writes the full datamodel next to the client. Both
// come from the same schema, so a mismatch means one of them is stale.
describe("generated Prisma datamodel", () => {
  it("lists the same models and fields as the generated client", () => {
    const full = PRISMA_DATAMODEL_MODELS.map((model) => [model.name, model.fields.map((field) => field.name)]);
    const slim = Prisma.dmmf.datamodel.models.map((model) => [model.name, model.fields.map((field) => field.name)]);
    expect(full).toEqual(slim);
  });

  it("keeps the field details the personal-data code reads", () => {
    const user = PRISMA_DATAMODEL_MODELS.find((model) => model.name === "User");
    const id = user?.fields.find((field) => field.name === "id");
    expect(id).toMatchObject({ isId: true, isRequired: true, isList: false, hasDefaultValue: true });
    const relation = PRISMA_DATAMODEL_MODELS.flatMap((model) => model.fields)
      .find((field) => field.kind === "object" && (field.relationFromFields?.length ?? 0) > 0);
    expect(relation).toBeDefined();
  });
});
