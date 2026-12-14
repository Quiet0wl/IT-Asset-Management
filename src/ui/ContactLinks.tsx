export function ContactLinks({ email, phone }: { email: string; phone: string }) {
  return (
    <>
      {email ? <a href={`mailto:${email}`} dir="ltr">{email}</a> : null}
      {phone ? <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} dir="ltr">{phone}</a> : null}
    </>
  );
}
