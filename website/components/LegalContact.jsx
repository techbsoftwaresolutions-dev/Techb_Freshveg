import { BUSINESS } from "@/lib/business";

// The "how to reach us" block every legal page ends with.
export default function LegalContact({ grievance = true }) {
  return (
    <>
      <p>
        <strong>{BUSINESS.legalName}</strong>
        <br />
        {BUSINESS.address}
        <br />
        Phone / WhatsApp: <a href={BUSINESS.phoneHref}>{BUSINESS.phone}</a>
        {BUSINESS.email ? (
          <>
            <br />
            Email: <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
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
