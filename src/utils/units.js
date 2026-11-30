// Units a dealer can choose. Anything else typed or dictated is mapped to one of these.
export const UNITS = [
  { value: "carton", label: "Carton" },
  { value: "pcs", label: "Pcs" },
  { value: "wholesale pack", label: "Wholesale pack" },
];

const MAP = {
  carton: "carton",
  cartons: "carton",
  ctn: "carton",
  box: "carton",
  boxes: "carton",
  pcs: "pcs",
  pc: "pcs",
  piece: "pcs",
  pieces: "pcs",
  nos: "pcs",
  no: "pcs",
  unit: "pcs",
  units: "pcs",
  pack: "wholesale pack",
  packs: "wholesale pack",
  wholesale: "wholesale pack",
  "wholesale pack": "wholesale pack",
  "wholesale packs": "wholesale pack",
};

const key = (u) => String(u || "").toLowerCase().trim().replace(/\s+/g, " ");

export const isSupportedUnit = (u) => Object.hasOwn(MAP, key(u));
export const normUnit = (u) => (Object.hasOwn(MAP, key(u)) ? MAP[key(u)] : "pcs");
export const unitLabel = (u) => UNITS.find((x) => x.value === normUnit(u))?.label || "Pcs";

