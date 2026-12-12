import { Avatar } from "@plop-ui/react";

const FACES = [
  { name: "Rosa", size: "lg", left: "3%", top: "7%", tilt: -8, duration: "17s", delay: "0s" },
  { name: "Jun", size: "md", left: "16%", top: "68%", tilt: 5, duration: "21s", delay: "-4s" },
  { name: "Ana", size: "sm", left: "28%", top: "18%", tilt: -3, duration: "19s", delay: "-8s" },
  { name: "Mika", size: "xl", left: "38%", top: "76%", tilt: 7, duration: "24s", delay: "-2s" },
  { name: "Paolo", size: "md", left: "48%", top: "5%", tilt: -6, duration: "18s", delay: "-6s" },
  { name: "Liza", size: "sm", left: "57%", top: "42%", tilt: 4, duration: "22s", delay: "-11s" },
  { name: "Nico", size: "lg", left: "66%", top: "14%", tilt: -5, duration: "20s", delay: "-3s" },
  { name: "Bea", size: "md", left: "74%", top: "72%", tilt: 8, duration: "23s", delay: "-9s" },
  { name: "Sam", size: "sm", left: "84%", top: "28%", tilt: -4, duration: "18s", delay: "-5s" },
  { name: "Tala", size: "xl", left: "90%", top: "60%", tilt: 6, duration: "25s", delay: "-7s" },
  { name: "Kiko", size: "md", left: "8%", top: "38%", tilt: 3, duration: "20s", delay: "-12s" },
  { name: "Maya", size: "sm", left: "23%", top: "88%", tilt: -7, duration: "22s", delay: "-1s" },
  { name: "Jose", size: "lg", left: "42%", top: "30%", tilt: 5, duration: "19s", delay: "-10s" },
  { name: "Rina", size: "sm", left: "59%", top: "84%", tilt: -2, duration: "24s", delay: "-4s" },
  { name: "Ella", size: "md", left: "79%", top: "4%", tilt: 7, duration: "21s", delay: "-8s" },
  { name: "Miguel", size: "sm", left: "94%", top: "88%", tilt: -6, duration: "18s", delay: "-6s" },
];

/** Drifting doodle faces behind paper sheets. Colors follow the active theme. */
export default function AvatarBackdrop({ className = "" }) {
  return (
    <div className={`avatar-backdrop ${className}`.trim()} aria-hidden="true">
      {FACES.map((face, index) => (
        <span
          key={`${face.name}-${index}`}
          className="avatar-backdrop__item"
          style={{
            left: face.left,
            top: face.top,
            "--avatar-duration": face.duration,
            "--avatar-delay": face.delay,
          }}
        >
          <Avatar name={face.name} size={face.size} tilt={face.tilt} />
        </span>
      ))}
    </div>
  );
}
