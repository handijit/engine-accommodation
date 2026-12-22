/** The marks of an extra charged by the night, by the person or by both; one without is once. */
const PER_NIGHT = "per_night";
const PER_PERSON = "per_person";

/** The extras a house starts with, out of use until the user writes their prices. */
const READY_EXTRAS = Object.freeze([
  { name: "Minibar", per: "piece" },
  { name: "Kahvaltı", per: "person_night" },
  { name: "Havaalanı transferi", per: "piece" },
  { name: "Ek yatak", per: "night" },
  { name: "Çamaşır", per: "piece" },
] as const);

export { PER_NIGHT, PER_PERSON, READY_EXTRAS };
