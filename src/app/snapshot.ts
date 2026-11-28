import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface Snapshot<T> {
  readonly value: T;
  readonly fetchedAt: number;
}

export interface SnapshotCodec<T> {
  readonly encode: (value: T) => unknown;
  readonly decode: (raw: unknown) => T | null;
}

export interface SnapshotStore {
  readonly read: <T>(name: string, codec: SnapshotCodec<T>) => Snapshot<T> | null;
  readonly write: <T>(name: string, codec: SnapshotCodec<T>, snapshot: Snapshot<T>) => Promise<void>;
}

const NAME = /^[a-z][a-z0-9-]{0,31}$/;

function fileFor(dir: string, name: string): string {
  if (!NAME.test(name)) throw new Error(`invalid snapshot name: ${name}`);
  return join(dir, `${name}.json`);
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

export function decodeSnapshot<T>(raw: unknown, codec: SnapshotCodec<T>): Snapshot<T> | null {
  if (!isRecord(raw) || typeof raw.fetchedAt !== "number" || !Number.isFinite(raw.fetchedAt)) return null;
  const value = codec.decode(raw.value);
  return value === null ? null : { value, fetchedAt: raw.fetchedAt };
}

export function createFileSnapshots(dir: string, log: (line: string) => void): SnapshotStore {
  return {
    read: (name, codec) => {
      const file = fileFor(dir, name);
      try {
        const snapshot = decodeSnapshot(JSON.parse(readFileSync(file, "utf8")), codec);
        if (snapshot === null) log(`snapshot ${file} has an unexpected shape, ignored`);
        return snapshot;
      } catch (error) {
        const code = isRecord(error) ? error.code : undefined;
        if (code !== "ENOENT") log(`snapshot ${file} unreadable, ignored: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
    },
    write: async (name, codec, snapshot) => {
      const file = fileFor(dir, name);
      const tmp = `${file}.tmp`;
      await mkdir(dir, { recursive: true });
      await writeFile(tmp, JSON.stringify({ fetchedAt: snapshot.fetchedAt, value: codec.encode(snapshot.value) }));
      await rename(tmp, file);
    },
  };
}
