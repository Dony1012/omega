import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, Menu, X } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { navigation } from '../data/siteConfig'
import { Brand } from './Brand'

export function Navbar() {
  const [open, setOpen] = useState(false)
  const [activeMenu, setActiveMenu] = useState<string | null>(null)
  const [scrolled, setScrolled] = useState(false)
  const headerRef = useRef<HTMLElement>(null)
  const scrollFrameRef = useRef<number | null>(null)
  const scrolledRef = useRef(false)
  const location = useLocation()

  useEffect(() => {
    const updateScrollState = () => setScrolled(window.scrollY > 24)
    const handleScroll = () => {
      if (scrollFrameRef.current !== null) return
      scrollFrameRef.current = window.requestAnimationFrame(() => {
        scrollFrameRef.current = null
        const nextScrolled = window.scrollY > 24
        if (scrolledRef.current === nextScrolled) return
        scrolledRef.current = nextScrolled
        setScrolled(nextScrolled)
      })
    }

    scrolledRef.current = window.scrollY > 24
    updateScrollState()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', handleScroll)
      if (scrollFrameRef.current !== null) {
        window.cancelAnimationFrame(scrollFrameRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!open && !activeMenu) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) {
        setOpen(false)
        setActiveMenu(null)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        setActiveMenu(null)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [activeMenu, open])

  const closeNavigation = () => {
    setOpen(false)
    setActiveMenu(null)
  }

  const isRouteActive = (to: string) => location.pathname === to || (to !== '/' && location.pathname.startsWith(`${to}/`))

  return (
    <>
      <div className="announcement"><span className="announcement-dot" /> PLATFORM INFORMATION <span className="announcement-divider">/</span> PUBLIC WEBSITE · FINANCIAL SERVICES NOT ENABLED</div>
      <header className={`site-header${scrolled ? ' site-header-scrolled' : ''}`} ref={headerRef}>
        <Brand />
        <button
          className="menu-toggle"
          type="button"
          aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={open}
          aria-controls="primary-navigation"
          onClick={() => {
            setOpen((current) => !current)
            setActiveMenu(null)
          }}
        >
          {open ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav id="primary-navigation" className={`primary-nav${open ? ' primary-nav-open' : ''}`} aria-label="Main navigation">
          {navigation.map((item) => item.type === 'link' ? (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={closeNavigation} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
              {item.label}
            </NavLink>
          ) : (
            <div
              className={`nav-dropdown${activeMenu === item.label ? ' nav-dropdown-open' : ''}`}
              key={item.label}
              onPointerEnter={() => {
                if (window.matchMedia('(min-width: 841px) and (hover: hover) and (pointer: fine)').matches) {
                  setActiveMenu(item.label)
                }
              }}
              onPointerLeave={() => {
                if (window.matchMedia('(min-width: 841px) and (hover: hover) and (pointer: fine)').matches) {
                  setActiveMenu((current) => current === item.label ? null : current)
                }
              }}
            >
              <button
                type="button"
                className={`nav-dropdown-trigger${item.children.some((child) => isRouteActive(child.to)) ? ' nav-dropdown-trigger-active' : ''}`}
                aria-expanded={activeMenu === item.label}
                aria-controls={`nav-submenu-${item.label.toLowerCase()}`}
                aria-current={item.children.some((child) => isRouteActive(child.to)) ? 'page' : undefined}
                onClick={() => setActiveMenu((current) => current === item.label ? null : item.label)}
              >
                {item.label}<ChevronDown size={13} aria-hidden="true" />
              </button>
              <div id={`nav-submenu-${item.label.toLowerCase()}`} className="nav-submenu" hidden={activeMenu !== item.label}>
                {item.children.map((child) => (
                  <NavLink
                    key={child.to}
                    to={child.to}
                    onClick={closeNavigation}
                    className={({ isActive }) => isActive ? 'nav-submenu-link active' : 'nav-submenu-link'}
                  >
                    {child.label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
          <div className="nav-actions">
            <Link className="nav-future" to="/login" onClick={closeNavigation}>Login</Link>
            <Link className="button button-gold nav-register" to="/register" onClick={closeNavigation}>Register <ArrowRight size={14} /></Link>
          </div>
        </nav>
      </header>
    </>
  )
}
