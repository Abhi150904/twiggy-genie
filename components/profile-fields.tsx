import { ALLERGENS, CITIES, DIETS } from "@/lib/schemas";

export type ProfileView = { email: string | null; diet: string; allergens: string[]; city: string; address: string; budget: number | null };

const DIET_LABELS = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };

export function readProfile(form: FormData) {
  return {
    diet: form.get("diet"), city: form.get("city"), address: form.get("address"), allergens: form.getAll("allergens"),
    budget: form.get("budget") ? Number(form.get("budget")) : null,
  };
}

export function DietAndAllergens({ value }: { value?: ProfileView }) {
  return (
    <>
      <label>Diet
        <select name="diet" defaultValue={value?.diet ?? "veg"}>{DIETS.map((d) => <option key={d} value={d}>{DIET_LABELS[d]}</option>)}</select>
      </label>
      <fieldset>
        <legend>Allergens to avoid</legend>
        <div className="checks">
          {ALLERGENS.map((a) => (
            <label key={a}><input type="checkbox" name="allergens" value={a} defaultChecked={value?.allergens.includes(a)} /> {a.replace("_", " ")}</label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export function ProfileFields({ value }: { value?: ProfileView }) {
  return (
    <>
      <DietAndAllergens value={value} />
      <label>City
        <select name="city" defaultValue={value?.city ?? "Bengaluru"}>{Object.keys(CITIES).map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label>Delivery address<input name="address" required maxLength={300} autoComplete="street-address" defaultValue={value?.address} /></label>
      <label>Budget per order, in rupees<input name="budget" type="number" min={1} max={100000} placeholder="Optional" defaultValue={value?.budget ?? undefined} /></label>
    </>
  );
}
