import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Delete your ZEROTHAM account",
  description:
    "How to delete your ZEROTHAM customer account and what happens to your data.",
};

// Read SUPPORT_EMAIL at request time: the frontend image is built once and
// configured afterwards through .env.frontend.
export const dynamic = "force-dynamic";

// Public page linked from the Google Play listing. Deletion itself happens in
// the app after the customer re-enters their password.
export default function DeleteAccountPage() {
  const contact = process.env.SUPPORT_EMAIL;
  return (
    <main className="mx-auto max-w-2xl px-6 py-12 text-sm leading-6">
      <h1 className="mb-4 text-2xl font-bold">Delete your ZEROTHAM account</h1>
      <p className="mb-6">
        You can delete your customer account at any time from the ZEROTHAM app.
      </p>
      <h2 className="mb-2 text-lg font-semibold">In the app</h2>
      <ol className="mb-6 list-decimal space-y-1 pl-6">
        <li>Open ZEROTHAM and sign in.</li>
        <li>Go to the Profile tab and choose Delete account.</li>
        <li>Enter your password and confirm.</li>
      </ol>
      <h2 className="mb-2 text-lg font-semibold">What is deleted</h2>
      <ul className="mb-6 list-disc space-y-1 pl-6">
        <li>
          Your sign-in is disabled immediately and you are signed out on every
          device.
        </li>
        <li>
          Your name, profile photo, mobile number, saved places, wishlist,
          notifications and push notification tokens are removed.
        </li>
        <li>
          Your email address is released, so it can be used to register again.
        </li>
      </ul>
      <h2 className="mb-2 text-lg font-semibold">What we keep</h2>
      <p className="mb-6">
        Booking, payment and refund records are kept, without your profile
        details, because partners and ZEROTHAM need them for accounting, tax and
        dispute purposes. Active passes stop working once the account is
        deleted, so please arrange any refund with the partner first.
      </p>
      <h2 className="mb-2 text-lg font-semibold">Cannot use the app?</h2>
      <p>
        {contact ? (
          <>
            Email{" "}
            <a className="underline" href={`mailto:${contact}`}>
              {contact}
            </a>{" "}
            from the address registered on your account and we will delete it
            for you.
          </>
        ) : (
          "Contact ZEROTHAM support from the email address registered on your account and we will delete it for you."
        )}
      </p>
    </main>
  );
}
