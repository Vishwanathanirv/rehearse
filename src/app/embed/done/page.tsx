import { DoneNotice } from "./DoneNotice";

export const metadata = { title: "Interview complete", robots: { index: false } };

export default function Done() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <DoneNotice />
    </main>
  );
}
