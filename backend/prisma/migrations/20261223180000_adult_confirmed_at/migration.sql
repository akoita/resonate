-- #3000: when the person confirmed they are 18 or older, asked once before AI generation.
ALTER TABLE "User" ADD COLUMN "adultConfirmedAt" TIMESTAMP(3);
