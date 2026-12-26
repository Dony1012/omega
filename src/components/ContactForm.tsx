import { useState, type FormEvent } from 'react'
import { ArrowRight, CircleAlert } from 'lucide-react'

export function ContactForm() {
  const [notice, setNotice] = useState('')

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setNotice('Not sent or stored: the contact form is not connected to a support inbox yet. Please do not include sensitive information.')
  }

  return (
    <form className="contact-form" onSubmit={submit}>
      <div className="form-field-row">
        <label className="form-field" htmlFor="contact-name"><span>Full name</span><input id="contact-name" name="name" autoComplete="name" minLength={2} maxLength={100} required placeholder="Your name" /></label>
        <label className="form-field" htmlFor="contact-email"><span>Email address</span><input id="contact-email" name="email" type="email" autoComplete="email" maxLength={254} required placeholder="you@example.com" /></label>
      </div>
      <label className="form-field" htmlFor="contact-subject"><span>Subject</span><input id="contact-subject" name="subject" minLength={3} maxLength={120} required placeholder="What can we help with?" /></label>
      <label className="form-field" htmlFor="contact-message"><span>Message</span><textarea id="contact-message" name="message" minLength={10} maxLength={3000} rows={5} required placeholder="Please do not include account credentials or sensitive financial information." /></label>
      <button className="button button-gold" type="submit">Submit inquiry <ArrowRight size={16} /></button>
      {notice && <p className="form-notice" role="status"><CircleAlert size={16} />{notice}</p>}
    </form>
  )
}
