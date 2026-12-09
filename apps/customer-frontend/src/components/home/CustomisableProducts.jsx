import { useState } from 'react'
import { Link } from 'react-router-dom'
import Button from '../ui/Button'
import { CUSTOMISATION_PRODUCTS } from '../../features/customisation/customisationProducts.js'
import useStartingPrices, { formatFrom } from '../../features/customisation/useStartingPrices.js'

// Home page row for the 3D products a customer designs themselves. It looks like the "Best-selling gifts"
// cards (square picture, label, name, price, button) and is fed by the same list as the 3D Customisation hub.
function CustomCard({ product, index, priceCents }) {
  const [hovered, setHovered] = useState(false)
  const tint = ['', 'bg-alt', 'bg-[#1F3046]'][index % 3]

  return (
    <article
      className="flex flex-col justify-between"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ transform: hovered ? 'translateY(-6px)' : 'translateY(0)', transition: 'transform 0.3s cubic-bezier(0.4,0,0.2,1)' }}
    >
      <div>
        <div
          className={`relative aspect-square w-full rounded-card overflow-hidden ${tint || 'bg-soft'}`}
          style={{
            border: hovered ? '1px solid rgba(217,174,78,0.45)' : '1px solid #262626',
            boxShadow: hovered ? '0 0 0 1px rgba(217,174,78,0.1), 0 16px 48px rgba(0,0,0,0.6)' : 'none',
            transition: 'border-color 0.3s ease, box-shadow 0.3s ease',
          }}
        >
          <Link to={product.route} className="block h-full w-full" aria-label={product.name}>
            <img
              src={product.image}
              alt={product.name}
              loading="lazy"
              className="h-full w-full object-cover"
              style={{ transform: hovered ? 'scale(1.08)' : 'scale(1)', transition: 'transform 0.5s cubic-bezier(0.4,0,0.2,1)' }}
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
          </Link>
          {product.badge && (
            <span className="absolute left-3 top-3 inline-flex items-center h-6 rounded-full px-2.5 text-[11.5px] font-semibold bg-secondary text-on-secondary">
              {product.badge}
            </span>
          )}
        </div>

        <div className="font-sans text-[12.5px] font-semibold text-muted uppercase tracking-[0.08em] mt-4">3D Customisable</div>
        <Link to={product.route} className="block">
          <h3 className="font-sans text-[16px] max-[761px]:text-[14.5px] font-semibold text-ink leading-[1.3] mt-1 mb-1 hover:text-accent transition-colors line-clamp-1">
            {product.name}
          </h3>
        </Link>
        <p className="text-[11.5px] text-muted line-clamp-2">{product.description}</p>
        {/* Only a price read from the admin settings is shown; the typed priceHint is never used here. */}
        {priceCents ? (
          <div className="mt-1.5 font-sans">
            <b className="text-[18px] font-bold text-ink">{formatFrom(priceCents)}</b>
          </div>
        ) : null}
      </div>

      <div className="mt-3.5">
        <Link to={product.route} className="block">
          <Button variant="secondary" size="sm" className="w-full h-[38px] max-[761px]:h-[40px] max-[761px]:text-[13px] max-[761px]:px-2.5">
            Customise Now
          </Button>
        </Link>
      </div>
    </article>
  )
}

export default function CustomisableProducts() {
  const startingPrices = useStartingPrices()
  const products = CUSTOMISATION_PRODUCTS.filter((p) => p.status === 'active')
  if (products.length === 0) return null

  return (
    <section className="py-21 max-[1041px]:py-16 max-[761px]:py-12 border-b border-line">
      <div className="mx-auto max-w-[1800px] px-10 max-[1041px]:px-7 max-[761px]:px-[18px]">
        <div className="flex flex-col min-[761px]:flex-row justify-between items-start min-[761px]:items-end gap-5 mb-8.5 max-[761px]:mb-6">
          <div>
            <span className="font-sans text-[12px] font-bold uppercase tracking-[0.16em] text-accent block">Design your own</span>
            <h2 className="font-display text-[38px] max-[761px]:text-[28px] font-semibold text-ink leading-[1.12] tracking-[-0.02em] mt-3">
              3D customisable gifts
            </h2>
            <p className="font-sans text-[15px] text-muted max-w-[44ch] mt-2.5">
              Pick a product, design it in 3D and see it live before we make it.
            </p>
          </div>
          <Link
            to="/3d-customisation"
            className="inline-flex items-center gap-2 font-sans text-[14.5px] font-semibold text-accent hover:text-accent-dark transition-colors"
          >
            <span>View all 3D products</span>
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        </div>

        <div className="grid grid-cols-2 min-[900px]:grid-cols-4 gap-6 max-[761px]:gap-3.5">
          {products.slice(0, 4).map((product, idx) => (
            <CustomCard key={product.id} product={product} index={idx} priceCents={startingPrices[product.id]} />
          ))}
        </div>
      </div>
    </section>
  )
}
