export const formatPhoneNumber = (value) => {
  const trimmedValue = value.trim();
  let digits = trimmedValue.replace(/\D/g, "");

  if (trimmedValue === "0") return "0";
  if (/^\+?251/.test(trimmedValue)) {
    digits = digits.slice(3);
  } else if (digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  digits = digits.slice(0, 9);
  if (!digits) return trimmedValue.startsWith("+251") ? "+251" : "";

  const groups = [
    digits.slice(0, 2),
    digits.slice(2, 5),
    digits.slice(5, 9),
  ].filter(Boolean);
  return `+251 ${groups.join(" ")}`;
};