function Card({ as: Element = 'section', className = '', children, ...props }) {
  return (
    <Element
      className={`rounded-card border border-border bg-white shadow-card ${className}`}
      {...props}
    >
      {children}
    </Element>
  )
}

export default Card
