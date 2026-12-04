import { Link } from "react-router-dom";
import "./ProductCard.css";

const ProductCard = ({ product, priority = false }) => {
  return (
    <article className="product-card">
      <div className="product-media frame motion-media">
        <img
          src={product.image}
          alt={product.imageAlt || product.name}
          style={product.imageStyle}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
        />
      </div>

      <div className="product-info">
        <h2 className="product-name">
          {product.slug ? <Link to={`/product/${product.slug}`}>{product.name}</Link> : product.name}
        </h2>
        {product.price && <p className="product-price">{product.price}</p>}
      </div>
    </article>
  );
};

export default ProductCard;