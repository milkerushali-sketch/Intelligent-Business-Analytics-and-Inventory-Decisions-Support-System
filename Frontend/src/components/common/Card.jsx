function Card({ as: Element = 'section', className = '', children, ...props }) {
  return (
    <Element
      className={`rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${className}`}
      {...props}
    >
      {children}
    </Element>
  )
}

export default Card
