import { Link, useParams } from "react-router-dom";
import useProducts from "../hooks/useProducts";
import "./ProductDetail.css";

function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function ProductDetail() {
  const { slug } = useParams();

  const { products, loading } = useProducts();
  // Match the stable slug first; the name-based match keeps old links working.
  const product =
    products.find((item) => item.slug === slug) ||
    products.find((item) => slugify(item.name) === slug);

  if (loading) {
    return (
      <section className="product-detail">
        <div className="product-detail__container">
          <p role="status">Loading…</p>
        </div>
      </section>
    );
  }

  if (!product) {
    return (
      <section className="product-detail">
        <div className="product-detail__container">
          <h1>Product Not Found</h1>
          <p>The product you are looking for is unavailable.</p>
          <Link to="/catalogue/bath-fittings" className="btn btn--primary">
            Back to Catalogue
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="product-detail">
      <div className="product-detail__container">
        <nav className="product-detail__breadcrumb" aria-label="Breadcrumb">
          <Link to="/">Home</Link>
          <span>/</span>
          <Link to={`/catalogue/${product.category}`}>Catalogue</Link>
          <span>/</span>
          <span>{product.name}</span>
        </nav>

        <div className="product-detail__grid">
          <div className="product-detail__image-wrap">
            <img
              src={product.image}
              alt={product.imageAlt || product.name}
              style={product.imageStyle}
              className="product-detail__image"
            />
          </div>

          <div className="product-detail__content">
            <p className="product-detail__category">
              {product.category.replace(/-/g, " ")}
            </p>

            <h1>{product.name}</h1>

            {product.price && <p className="product-detail__price">{product.price}</p>}

            <p className="product-detail__description">
              {product.description ||
                "Explore quality and reliable products from PRV Bath Fittings. Contact our team for product specifications, availability, dealer pricing and further details."}
            </p>

            {product.specs.length > 0 && (
              <dl className="product-detail__specs">
                {product.specs.map((s) => (
                  <div key={s.label}>
                    <dt>{s.label}</dt>
                    <dd>{s.value}</dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="product-detail__actions">
              <Link
                to={`/contact?product=${encodeURIComponent(product.name)}`}
                className="btn btn--primary"
              >
                Enquire Now
              </Link>

              <Link
                to={`/catalogue/${product.category}`}
                className="btn btn--secondary"
              >
                Back to Catalogue
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ProductDetail;