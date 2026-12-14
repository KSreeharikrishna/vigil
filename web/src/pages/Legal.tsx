import { Link } from 'react-router-dom'
import { Logo } from '../components/Logo'

// Fill these in before publishing to the app stores.
const OPERATOR = 'Vigil'
const CONTACT = 'privacy@your-domain.example'
const UPDATED = '3 December 2026'

function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <Link to="/" className="mb-10 flex items-center gap-2.5">
        <Logo className="size-8" />
        <span className="text-lg font-semibold">Vigil</span>
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight text-white">{title}</h1>
      <p className="mt-2 text-sm text-slate-500">Last updated {UPDATED}</p>
      <div className="mt-8 space-y-6 text-[15px] leading-relaxed text-slate-300 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-white [&_li]:ml-5 [&_li]:list-disc">{children}</div>
    </div>
  )
}

export function Privacy() {
  return (
    <Page title="Privacy policy">
      <p>
        {OPERATOR} (“we”) provides a camera surveillance service with face recognition. This policy explains what we collect, why, and the choices you have. Subscribers (“you”) control the cameras and decide who is enrolled; for footage and face data, you are the controller and we process it on your behalf.
      </p>
      <h2>What we collect</h2>
      <ul>
        <li><b>Account data</b>: your name, email address and profile picture from Google sign-in.</li>
        <li><b>Billing data</b>: your subscription status. Card details are handled by Stripe and never reach our servers.</li>
        <li><b>Camera data</b>: live video frames, recordings and snapshots from cameras you pair.</li>
        <li><b>Face data</b>: photos of people you enrol and numeric face descriptors computed from them and from faces seen by your cameras. These are biometric data.</li>
        <li><b>Activity logs</b>: when recognised and unknown people entered and left each room, and alerts.</li>
        <li><b>Room fingerprints</b>: small colour and edge summaries of what each camera sees, used to recognise which room a movable camera is in. They are not images and cannot be turned back into one.</li>
      </ul>
      <h2>How we use it</h2>
      <ul>
        <li>To provide the service: recognising enrolled people, logging entries and exits, sending alerts and showing footage.</li>
        <li>To bill your subscription and keep the service secure.</li>
        <li>We do not sell personal data, use it for advertising, or train models on it.</li>
      </ul>
      <h2>Consent and your responsibilities</h2>
      <p>
        You must have the right to record in the places your cameras cover, display any required camera notices, and obtain each person's consent before enrolling their face. Face recognition and biometric data are regulated in many places (for example GDPR, BIPA, and India's DPDP Act).
      </p>
      <h2>Isolation, storage and retention</h2>
      <ul>
        <li>Each subscriber's cameras, faces, logs and footage are isolated to their account and served only through authenticated or short-lived signed links.</li>
        <li>Recordings are deleted automatically after your plan's retention period (7, 30 or 90 days).</li>
        <li>You can delete any person, recording or camera at any time, and delete your whole account and all its data from Account settings.</li>
      </ul>
      <h2>Sharing</h2>
      <p>We share data only with providers that run the service for us (hosting, Google for sign-in, Stripe for payments), or when the law requires it.</p>
      <h2>Your rights</h2>
      <p>You can access, export (CSV), correct or delete your data. People recorded by a subscriber's cameras should contact that subscriber first; we will help subscribers respond. Contact us at {CONTACT}.</p>
      <h2>Children</h2>
      <p>The service is not directed to children under 16 and they may not create accounts.</p>
    </Page>
  )
}

export function Terms() {
  return (
    <Page title="Terms of service">
      <p>By creating an account or using the {OPERATOR} apps you agree to these terms.</p>
      <h2>The service</h2>
      <p>{OPERATOR} turns your devices into cameras, recognises people you enrol, logs entries and exits, and raises alerts. Recognition can be wrong. Do not rely on it as your only security measure or to make decisions with legal effect about a person.</p>
      <h2>Acceptable use</h2>
      <ul>
        <li>Only record places you own or have permission to monitor, and follow local surveillance, privacy and biometric laws.</li>
        <li>Only enrol people who have agreed to it.</li>
        <li>Do not use the service to stalk, harass or covertly monitor anyone, or in private spaces such as bathrooms or bedrooms of others.</li>
      </ul>
      <h2>Subscriptions</h2>
      <p>Paid plans are charged per camera and renew monthly until cancelled. When you add or remove cameras from your subscription, the change is prorated on your next invoice. You can cancel at any time from the billing portal; access continues until the end of the paid period.</p>
      <h2>Termination</h2>
      <p>We may suspend accounts that break these terms. You can delete your account at any time.</p>
      <h2>Liability</h2>
      <p>The service is provided “as is”. To the extent the law allows, our liability is limited to the fees you paid in the previous three months.</p>
      <h2>Contact</h2>
      <p>{CONTACT}</p>
    </Page>
  )
}
