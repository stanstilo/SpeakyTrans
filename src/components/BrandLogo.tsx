/** The SpeakyTrans logo. The speech bubble holds the "s", so the word beside it starts at "p". */
export function BrandLogo() {
  return (
    <span className="brand-logo" role="img" aria-label="SpeakyTrans">
      <svg className="brand-mark" viewBox="9 12 52 53" aria-hidden="true">
        <path className="brand-bubble" d="M35 13c14 0 25 9.6 25 22.5S49 58 35 58h-3.5c-3 1.2-6 4.2-10 6-1.2.5-2-.4-1.6-1.6l2-7.4C14.5 51.5 10 44.3 10 35.5 10 22.6 21 13 35 13Z" />
        <path className="brand-waves" d="M23 25c-6.6 6.6-6.6 15.9 0 22.5M28.6 30.5c-3.6 3.6-3.6 8 0 11.6" />
        <path className="brand-s" d="M51 28.3c-1.6-2.4-4.6-3.7-8-3.7-4.3 0-7.3 2-7.3 5.3 0 7.3 15.9 3.8 15.9 11.6 0 3.9-3.7 6.3-8.6 6.3-4.1 0-7.5-1.5-9.2-4.3" />
      </svg>
      <span className="brand-word" aria-hidden="true">peaky<span>trans</span></span>
    </span>
  );
}
