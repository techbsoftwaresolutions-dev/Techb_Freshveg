import { BUSINESS } from "@/lib/business";

// The "how to reach us" block every legal page ends with. `email` is the
// address for that page's questions (support, unless the page passes its own).
export default function LegalContact({ grievance = true, email = BUSINESS.email }) {
  return (
    <>
      <p>
        <strong>{BUSINESS.legalName}</strong>
        <br />
        {BUSINESS.address}
        <br />
        Phone / WhatsApp: <a href={BUSINESS.phoneHref}>{BUSINESS.phone}</a>
        {email ? (
          <>
            <br />
            Email: <a href={`mailto:${email}`}>{email}</a>
          </>
        ) : null}
      </p>
      {grievance ? (
        <p>
          <strong>Grievance Officer</strong>
          {BUSINESS.grievanceOfficer ? `: ${BUSINESS.grievanceOfficer}` : ""}
          <br />
          {BUSINESS.legalName}, {BUSINESS.address}
          <br />
          Phone: <a href={BUSINESS.phoneHref}>{BUSINESS.phone}</a>
          {BUSINESS.grievanceEmail ? (
            <>
              {" "}· Email: <a href={`mailto:${BUSINESS.grievanceEmail}`}>{BUSINESS.grievanceEmail}</a>
            </>
          ) : null}
          <br />
          We acknowledge a complaint within 48 hours and resolve it within one month of receiving it.
        </p>
      ) : null}
    </>
  );
}
