import useReveal from "../../hooks/useReveal";

export default function Reveal({
  as: asProp = "div",
  delay = 0,
  className = "",
  style,
  children,
  ...rest
}) {
  const ref = useReveal();
  const Element = asProp;

  return (
    <Element
      ref={ref}
      className={`reveal ${className}`.trim()}
      style={{ "--reveal-delay": `${delay}ms`, ...style }}
      {...rest}
    >
      {children}
    </Element>
  );
}