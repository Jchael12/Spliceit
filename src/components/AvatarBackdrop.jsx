import { Avatar } from "@plop-ui/react";
import { FACES } from "./avatarFaces";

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
