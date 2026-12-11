const PHONE = "919003597158";
const MESSAGE = "Hi Hosur Basket, I need help with my order.";

export default function WhatsAppChat() {
  const href = `https://wa.me/${PHONE}?text=${encodeURIComponent(MESSAGE)}`;

  return (
    <a
      className="whatsapp-chat"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with Hosur Basket on WhatsApp"
      title="Chat with us on WhatsApp"
    >
      <img src="/whatsapp-icon.png" alt="" width="52" height="52" />
    </a>
  );
}
