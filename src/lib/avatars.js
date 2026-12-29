// Stable face seeds shared by both profile APIs and the avatar picker.
export const avatarChoices = [
  "Rosa", "Jun", "Ana", "Mika", "Paolo", "Liza", "Nico", "Bea",
  "Sam", "Tala", "Kiko", "Maya", "Jose", "Rina", "Ella", "Miguel",
];

export function validAvatar(value) {
  return value === "" || avatarChoices.includes(value);
}
