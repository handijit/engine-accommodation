import { defineRecord } from "@handijitcom/engine-kit";

/**
 * Kanal (`channels.channel`): a site the rooms are sold on. Its bookings are taken from its list;
 * nothing is sent to it.
 */
const CHANNEL = defineRecord({
  id: "channel",
  module: "channels",
  class: "main",
  channel: "channels.channel",
  terms: { one: "channel", many: "channel.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Kanalın adı",
      required: true,
      maxLength: 60,
      search: true,
      help: "Rezervasyonların geldiği site.",
    },
    account: {
      kind: "ref",
      label: "Oda ücretini kanal öderse hesabı",
      record: "guest",
      display: "name",
      table: "party_account",
      help: "Misafir ödüyorsa boş bırakın.",
    },
    commission_pct: {
      kind: "number",
      label: "Komisyon oranı",
      scale: "pct2",
      min: 0,
      max: 10_000,
      help: "Kanal öderken keseceği pay; yalnız odayı kanal ödüyorsa yazılır.",
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    account_name: { kind: "text", label: "Kanalın hesabı", readOnly: true },
    imported_at: { kind: "instant", label: "Son liste", readOnly: true },
  },
  title: "name",
  rules: ({ account, commission_pct: share }) =>
    typeof share === "number" && share > 0 && typeof account !== "string"
      ? [
          {
            field: "account",
            message: "Komisyon için odayı ödeyen kanalın hesabını seçin.",
          },
        ]
      : [],
  list: {
    columns: [
      { field: "name" },
      { field: "account_name", sortable: false },
      { field: "commission_pct", sortable: false },
      { field: "imported_at", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      {
        id: "active",
        label: "Kullanımda",
        field: "active",
        kind: "boolean",
      },
    ],
  },
  import: false,
  export: { columns: ["name", "account_name", "commission_pct", "active"] },
  print: false,
});

export { CHANNEL };
