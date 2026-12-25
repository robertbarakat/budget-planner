import { Fragment } from 'react'
import { DropdownMenu } from 'radix-ui'
import { Link, useLocation } from 'react-router'
import { useSession } from '../api/auth.queries.tsx'
import { LogoutIcon, MoreIcon } from './icons.tsx'
import { menuGroups, mobileNavItems } from './nav-items.ts'
import { navIcons } from './nav-icons.tsx'
import './MobileMenu.css'

/** "Altro" nella barra inferiore del telefono: clienti, tasse, conti, voci, ricorrenze, export ed uscita. */
export default function MobileMenu() {
  const { signOut } = useSession()
  const { pathname } = useLocation()
  // Le voci già nella barra si segnano lì.
  const current = menuGroups.some((g) => g.items.some((item) => !mobileNavItems.some((m) => m.to === item.to) && pathname.startsWith(item.to)))
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="mobile-nav__item" aria-current={current ? 'page' : undefined}>
        <MoreIcon />
        <span className="mobile-nav__label">Altro</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="mobile-menu" side="top" align="end" sideOffset={8}>
          {menuGroups.map((group) => (
            <Fragment key={group.label}>
              <DropdownMenu.Label className="mobile-menu__label">{group.label}</DropdownMenu.Label>
              {group.items.map((item) => (
                <DropdownMenu.Item key={item.to} asChild>
                  <Link to={item.to} className="mobile-menu__item">
                    {navIcons[item.to]}
                    {item.label}
                  </Link>
                </DropdownMenu.Item>
              ))}
            </Fragment>
          ))}
          <DropdownMenu.Separator className="mobile-menu__separator" />
          <DropdownMenu.Item className="mobile-menu__item" onSelect={() => void signOut()}>
            <LogoutIcon />
            Esci
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
