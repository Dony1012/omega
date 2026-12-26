import { useState, type FormEvent } from 'react'
import { ArrowRight, CircleAlert } from 'lucide-react'

export function NewsletterForm() {
  const [notice, setNotice] = useState('')

  const subscribe = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setNotice('Not subscribed: newsletter storage and email delivery are not connected.')
  }

  return (
    <form className="newsletter-form" onSubmit={subscribe}>
      <label className="sr-only" htmlFor="newsletter-email">Email address</label>
      <input id="newsletter-email" name="email" type="email" autoComplete="email" maxLength={254} required placeholder="Your email address" />
      <button type="submit" aria-label="Submit newsletter form"><ArrowRight size={17} /></button>
      {notice && <span className="newsletter-notice" role="status"><CircleAlert size={13} />{notice}</span>}
    </form>
  )
}
