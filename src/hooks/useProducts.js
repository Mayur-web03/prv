import { useEffect, useState } from "react";
import { api } from "../api/client";
import staticProducts from "../data/product";

// Bundled images for the four starter products, used until staff upload their own.
const STATIC_IMAGE = Object.fromEntries(staticProducts.map((p) => [p.slug, p.image]));

const FALLBACK = staticProducts.map((p) => ({
  id: String(p.id),
  slug: p.slug,
  name: p.name,
  category: p.category,
  price: p.price,
  image: p.image,
  imageAlt: p.name,
  imageStyle: undefined,
  description: "",
  specs: [],
  unit: "pcs",
}));

const normalise = (p) => ({
  id: p.id,
  slug: p.slug,
  name: p.name,
  category: p.category,
  price: p.priceText || "",
  image: p.imageUrl || STATIC_IMAGE[p.slug] || null,
  imageAlt: p.imageAlt || p.name,
  imageStyle: p.imageUrl ? { objectPosition: `${p.focalX}% ${p.focalY}%` } : undefined,
  description: p.description || "",
  specs: p.specs || [],
  unit: p.unit,
});

let cache = null; // { at, list }
let inflight = null;
const TTL = 60_000;

function load() {
  if (cache && Date.now() - cache.at < TTL) return Promise.resolve(cache.list);
  if (!inflight) {
    inflight = api
      .get("/public/products")
      .then((d) => {
        cache = { at: Date.now(), list: d.products.map(normalise) };
        return cache.list;
      })
      .catch(() => FALLBACK) // demo mode / offline: keep the site working from the bundled list
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export const invalidateProducts = () => {
  cache = null;
};

// All active products. Pass a category slug to filter.
export default function useProducts(category) {
  const [list, setList] = useState(cache?.list || null);
  useEffect(() => {
    let alive = true;
    load().then((l) => alive && setList(l));
    return () => {
      alive = false;
    };
  }, []);
  const products = list ? (category ? list.filter((p) => p.category === category) : list) : [];
  return { products, loading: list === null };
}
