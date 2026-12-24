import type { ButtonHTMLAttributes, MouseEvent } from 'react'
import { useAction } from '../lib/use-action.ts'
import { useFormBusy } from './Form.tsx'
import './Button.css'

// `link*` = aspetto di collegamento testuale; `plain` = nessuno stile proprio (lo dà `className`).
const VARIANTS = {
  primary: 'button button--primary',
  secondary: 'button button--secondary',
  destructive: 'button button--destructive',
  link: 'text-link',
  'link-quiet': 'text-link text-link--quiet',
  'link-strong': 'text-link text-link--strong',
  plain: '',
} as const

export type ButtonVariant = keyof typeof VARIANTS

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  variant?: ButtonVariant
  /** Operazione in corso: il pulsante non risponde ai click e mostra un indicatore. */
  loading?: boolean
  /** Se restituisce una promessa, il pulsante si blocca da solo fino alla fine. */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => unknown
}

export default function Button({
  variant = 'primary',
  loading = false,
  type = 'button',
  disabled,
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  const [run, running] = useAction(onClick)
  const submitting = useFormBusy() && type === 'submit'
  const busy = loading || running || submitting
  const classes = [VARIANTS[variant], busy ? 'button--loading' : '', className].filter(Boolean).join(' ')

  return (
    <button
      {...rest}
      type={type}
      className={classes}
      onClick={onClick && run}
      // `disabled` nativo: blocca click e tastiera.
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy && <span className="button__spinner" aria-hidden="true" />}
      <span className="button__label">{children}</span>
      {busy && <span className="visually-hidden"> Operazione in corso</span>}
    </button>
  )
}
