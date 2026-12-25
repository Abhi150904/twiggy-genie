/** Creates the tables, loads the dataset and adds the public demo logins from the README. Safe to run again. */
import { createUser } from "../lib/auth";
import { setupPostgres } from "../lib/db";
import { AppError } from "../lib/errors";
import { profileSchema } from "../lib/schemas";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL in .env.local first");
console.log("Seeded:", (await setupPostgres(process.env.DATABASE_URL))[0]);

const demos = [
  { email: "veg@twiggy.test", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
  { email: "jain@twiggy.test", diet: "jain", allergens: ["gluten"], city: "Mumbai", budget: 400 },
  { email: "nonveg@twiggy.test", diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: null },
];
for (const { email, ...profile } of demos) {
  await createUser(profileSchema.parse(profile), { email, password: "twiggy-demo" }).catch((e) => {
    if (!(e instanceof AppError && e.code === "email_taken")) throw e;
  });
}
console.log("Demo logins ready");
process.exit(0);
