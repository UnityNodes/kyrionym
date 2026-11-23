import { assertCmcOk } from "./quotes.ts";
import type { ContractEntry } from "../wallet/types.ts";

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseContract(raw: unknown, cryptoId: number, where: string): ContractEntry {
  if (!isRecord(raw)) throw new Error(`${where}: contract entry is not an object`);
  const address = raw.contract_address;
  const platform = isRecord(raw.platform) ? raw.platform.name : undefined;
  if (typeof address !== "string" || address.length === 0) throw new Error(`${where}: contract_address is not a string`);
  if (typeof platform !== "string" || platform.length === 0) throw new Error(`${where}: platform name is missing`);
  return { cryptoId, platform, address };
}

function parseCoin(key: string, raw: unknown): readonly ContractEntry[] {
  const where = `data.${key}`;
  if (!isRecord(raw)) throw new Error(`${where} is not an object`);
  const cryptoId = raw.id;
  if (typeof cryptoId !== "number" || !Number.isInteger(cryptoId)) throw new Error(`${where}: id is not an integer`);
  const contracts = raw.contract_address;
  if (contracts === undefined || contracts === null) return [];
  if (!Array.isArray(contracts)) throw new Error(`${where}: contract_address is not an array`);
  return contracts.map((c, i) => parseContract(c, cryptoId, `${where}.contract_address[${i}]`));
}

export function parseInfo(body: unknown): readonly ContractEntry[] {
  const ok = assertCmcOk(body);
  if (!isRecord(ok.data)) throw new Error("CMC info response has no data");
  return Object.entries(ok.data).flatMap(([key, coin]) => parseCoin(key, coin));
}
