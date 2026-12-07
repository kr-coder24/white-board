const { domainToASCII } = require("node:url");

function normalizeEmail(value) {
  if (typeof value !== "string") return "";
  const address = value.trim().toLowerCase();
  const parts = address.split("@");
  if (parts.length !== 2) return "";
  const [local, domain] = parts;
  if (local.length > 64 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)) return "";
  if (!/^[\p{L}\p{M}\p{N}.-]+$/u.test(domain)) return "";
  const host = domainToASCII(domain);
  const labels = host.split(".");
  if (labels.length < 2 || !/[a-z]/.test(labels.at(-1))) return "";
  if (labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return "";
  const email = `${local}@${host}`;
  return email.length <= 254 ? email : "";
}

module.exports = { normalizeEmail };
