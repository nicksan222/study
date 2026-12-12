import { dlopen, FFIType } from 'bun:ffi';

/**
 * Private desktop bus ownership and bounded process waiting; Linux only.
 *
 * Shell callers run this file by path, including from copied trees in tests, so it
 * depends only on Bun itself.
 */
import { $ } from 'bun';

const dead = new Set(['Z', 'X']);

const stateFiles = ['dbus.pid', 'dbus.identity', 'dbus.sock'];

const busQuery = [
  'dbus-send',
  '--session',
  '--print-reply',
  '--dest=org.freedesktop.DBus',
  '/org/freedesktop/DBus',
  'org.freedesktop.DBus.ListNames'
];

const usage = `usage: lifecycle.ts wait-exit <target>
       lifecycle.ts dbus <ensure|status|stop> [--state DIR] [--env-file FILE] [--address-only]`;

interface BusStatus {
  dbus: boolean;
  pid: number | null;
  address: string;
  owned: boolean;
}

/** Race-free process signalling: the handle keeps naming the verified process. */
export interface ProcessHandles {
  open: (pid: number) => number;
  terminate: (handle: number) => void;
  close: (handle: number) => void;
}

type Verify = (pid: number, start: string, bus: string) => Promise<void>;

class UsageError extends Error {}

const missing = (error: unknown) =>
  error instanceof Error &&
  'code' in error &&
  ['ENOENT', 'ESRCH', 'ECONNREFUSED'].includes(String(error.code));

async function readIfPresent(path: string) {
  try {
    return await Bun.file(path).text();
  } catch (error) {
    if (missing(error)) return undefined;

    throw error;
  }
}

/** Fields of `/proc/<pid>/stat` after the command name: state is 0, start time 19. */
async function processStat(pid: number) {
  const source = await readIfPresent(`/proc/${pid}/stat`);

  if (source === undefined) return undefined;

  const end = source.lastIndexOf(') ');
  const fields = source
    .slice(end + 2)
    .trim()
    .split(/\s+/);

  if (end < 0 || fields.length < 20) throw new Error('malformed process stat');

  return fields;
}

const running = (fields: string[] | undefined) => fields !== undefined && !dead.has(fields[0]!);

async function active(target: number) {
  if (target > 0) return running(await processStat(target));

  for await (const entry of new Bun.Glob('[0-9]*').scan({ cwd: '/proc', onlyFiles: false })) {
    const fields = /^\d+$/.test(entry) ? await processStat(Number(entry)) : undefined;

    if (running(fields) && Number(fields![2]) === -target) return true;
  }

  return false;
}

async function waitExit(target: number, budget = 5000) {
  if (Math.abs(target) <= 1 || Math.abs(target) > 2_147_483_647)
    throw new Error('expected a PID or negative process-group ID greater than 1');

  const deadline = performance.now() + budget;

  while (await active(target)) {
    const remaining = deadline - performance.now();

    if (remaining <= 0) return false;

    await Bun.sleep(Math.min(100, remaining));
  }

  return true;
}

async function address(state: string) {
  const socket = `${(await $`realpath -m -- ${state}`.text()).trimEnd()}/dbus.sock`;
  let quoted = '';

  for (const byte of new TextEncoder().encode(socket)) {
    const character = String.fromCodePoint(byte);

    quoted += /[\w/.~-]/.test(character)
      ? character
      : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }

  return `unix:path=${quoted}`;
}

async function verify(pid: number, start: string, bus: string) {
  const [owner, fields, command] = await Promise.all([
    Bun.file(`/proc/${pid}`).stat(),
    processStat(pid),
    Bun.file(`/proc/${pid}/cmdline`).text()
  ]);
  const args = command.split('\0');
  const expected =
    owner.uid === process.getuid?.() &&
    running(fields) &&
    fields![19] === start &&
    args[0]!.split('/').at(-1) === 'dbus-daemon' &&
    args.includes(`--address=${bus}`);

  if (!expected)
    throw new Error('desktop D-Bus: process identity or ownership changed; left untouched');
}

function libc() {
  return dlopen('libc.so.6', {
    open: { args: [FFIType.cstring, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    close: { args: [FFIType.i32], returns: FFIType.i32 },
    syscall: {
      args: [FFIType.i64, FFIType.i64, FFIType.i64, FFIType.i64, FFIType.i64],
      returns: FFIType.i64
    }
  }).symbols;
}

/** `pidfd_open` and `pidfd_send_signal`, or nothing where the kernel or libc lacks them. */
function linuxProcessHandles(): ProcessHandles | undefined {
  try {
    const { syscall, close } = libc();

    return {
      open(pid) {
        const handle = Number(syscall(434n, BigInt(pid), 0n, 0n, 0n));

        if (handle < 0)
          throw new Error(`desktop D-Bus: could not open pidfd for process ${pid}; left untouched`);

        return handle;
      },
      terminate(handle) {
        if (syscall(424n, BigInt(handle), 15n, 0n, 0n) !== 0n)
          throw new Error('desktop D-Bus: could not signal the managed bus');
      },
      close: (handle) => void close(handle)
    };
  } catch {
    return undefined;
  }
}

export async function signalBus(
  pid: number,
  start: string,
  bus: string,
  handles: ProcessHandles | null | undefined = linuxProcessHandles(),
  check: Verify = verify
) {
  if (!handles) throw new Error('desktop D-Bus: pidfd support unavailable; left untouched');

  const handle = handles.open(pid);

  try {
    await check(pid, start, bus);
    handles.terminate(handle);
  } finally {
    handles.close(handle);
  }
}

async function recordedPid(state: string) {
  const value = (await readIfPresent(`${state}/dbus.pid`))?.trim();

  if (value === undefined) return undefined;

  if (!/^\d+$/.test(value) || Number(value) <= 1 || Number(value) > 4_294_967_295)
    throw new Error('desktop D-Bus: malformed dbus.pid; left untouched');

  return Number(value);
}

async function identity(state: string, pid: number) {
  const values = ((await readIfPresent(`${state}/dbus.identity`)) ?? '').trim().split(/\s+/);

  if (values.length !== 2 || values[0] !== String(pid) || !/^\d+$/.test(values[1]!))
    throw new Error('desktop D-Bus: invalid process identity; left untouched');

  return values[1]!;
}

async function ownedPid(state: string, bus: string) {
  try {
    const candidate = await recordedPid(state);

    if (candidate === undefined) return null;

    await verify(candidate, await identity(state, candidate), bus);

    return candidate;
  } catch {
    return null;
  }
}

function responds(bus: string, budget: number) {
  if (budget <= 0) return false;

  try {
    const result = Bun.spawnSync(busQuery, {
      env: { ...Bun.env, DBUS_SESSION_BUS_ADDRESS: bus },
      stdout: 'ignore',
      stderr: 'ignore',
      timeout: budget
    });

    return result.exitCode === 0;
  } catch {
    return false;
  }
}

async function status(state: string, budget = 2000): Promise<BusStatus> {
  const bus = await address(state);
  const pid = await ownedPid(state, bus);

  return { dbus: pid !== null && responds(bus, budget), pid, address: bus, owned: pid !== null };
}

/** Holds `dbus.lock` exclusively; the descriptor is close-on-exec so the daemon never inherits it. */
async function locked<Result>(state: string, work: () => Promise<Result>) {
  await $`mkdir -p ${state}`.quiet();

  const { open, flock, close } = libc();
  const path = new TextEncoder().encode(`${state}/dbus.lock\0`);
  // O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC
  const descriptor = open(path, 0o1 | 0o100 | 0o2000 | 0o2000000, 0o644);

  if (descriptor < 0) throw new Error('desktop D-Bus: could not open dbus.lock');

  try {
    const deadline = performance.now() + 5000;

    // LOCK_EX | LOCK_NB
    while (flock(descriptor, 2 | 4) !== 0) {
      if (performance.now() >= deadline) throw new Error('desktop D-Bus: lock timed out');

      await Bun.sleep(20);
    }

    return await work();
  } finally {
    close(descriptor);
  }
}

async function exportEnv(path: string, bus: string) {
  const source = (await readIfPresent(path)) ?? '';
  const lines = source
    .split('\n')
    .filter((line) => line && !line.startsWith('export DBUS_SESSION_BUS_ADDRESS='));
  const temporary = `${path}.${process.pid}.tmp`;

  lines.push(`export DBUS_SESSION_BUS_ADDRESS='${bus}'`);

  try {
    await Bun.write(temporary, '');
    await $`chmod 600 -- ${temporary}`.quiet();
    await Bun.write(temporary, `${lines.join('\n')}\n`);
    await $`mv -f ${temporary} ${path}`.quiet();
  } finally {
    await $`rm -f ${temporary}`.quiet();
  }
}

async function removeState(state: string, names = stateFiles) {
  await $`rm -f ${names.map((name) => `${state}/${name}`)}`.quiet();
}

async function refuseUnmanagedListener(path: string) {
  try {
    const connection = await Promise.race([
      Bun.connect({ unix: path, socket: { data() {} } }),
      Bun.sleep(2000).then(() => {
        throw new Error('desktop D-Bus: socket probe timed out');
      })
    ]);

    connection.end();
  } catch (error) {
    if (missing(error)) return;

    throw error;
  }

  throw new Error('desktop D-Bus: unmanaged listener; left untouched');
}

async function awaitBus(state: string, child: Bun.Subprocess) {
  const fields = await processStat(child.pid);

  if (fields === undefined) throw new Error('desktop D-Bus: daemon exited during startup');

  await Bun.write(`${state}/dbus.identity`, `${child.pid} ${fields[19]}\n`);
  await Bun.write(`${state}/dbus.pid`, `${child.pid}\n`);

  const deadline = performance.now() + 5000;

  while (child.exitCode === null && child.signalCode === null && performance.now() < deadline) {
    const current = await status(state, Math.min(2000, deadline - performance.now()));

    if (current.dbus) return current;

    await Bun.sleep(20);
  }

  throw new Error('desktop D-Bus: did not start; inspect dbus.log');
}

async function start(state: string, bus: string) {
  await refuseUnmanagedListener(`${state}/dbus.sock`);
  await removeState(state);

  // The shell only redirects both streams to one log, then becomes the daemon.
  const child = Bun.spawn(
    [
      'sh',
      '-c',
      'exec "$@" >"$0" 2>&1',
      `${state}/dbus.log`,
      'dbus-daemon',
      '--session',
      '--nofork',
      '--nopidfile',
      `--address=${bus}`
    ],
    { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', detached: true }
  );
  const discard = async () => {
    child.kill('SIGKILL');
    await child.exited;
    await removeState(state);
  };
  const interrupted = (signal: NodeJS.Signals) =>
    void discard().then(() => process.exit(signal === 'SIGINT' ? 130 : 143));

  process.on('SIGINT', interrupted);
  process.on('SIGTERM', interrupted);

  try {
    const current = await awaitBus(state, child);

    child.unref();

    return current;
  } catch (error) {
    await discard();

    throw error;
  } finally {
    process.off('SIGINT', interrupted);
    process.off('SIGTERM', interrupted);
  }
}

async function reuse(state: string, pid: number, bus: string) {
  await verify(pid, await identity(state, pid), bus);

  const current = await status(state);

  if (!current.dbus)
    throw new Error('desktop D-Bus: managed process is not responding; inspect dbus.log');

  return current;
}

function ensure(state: string, envFile?: string) {
  return locked(state, async () => {
    const bus = await address(state);
    const pid = await recordedPid(state);
    const current =
      pid !== undefined && (await active(pid))
        ? await reuse(state, pid, bus)
        : await start(state, bus);

    if (envFile) await exportEnv(envFile, bus);

    return current;
  });
}

function stop(state: string) {
  return locked(state, async () => {
    const pid = await recordedPid(state);

    if (pid !== undefined && (await active(pid))) {
      await signalBus(pid, await identity(state, pid), await address(state));

      if (!(await waitExit(pid))) throw new Error('desktop D-Bus: managed bus is still stopping');

      await removeState(state, ['dbus.sock']);
    }

    // Never remove an unowned socket: it may belong to somebody else.
    await removeState(state, ['dbus.pid', 'dbus.identity']);
  });
}

function busOptions(args: string[]) {
  const options = {
    state: Bun.fileURLToPath(new URL('../../../target/desktop', import.meta.url)),
    envFile: undefined as string | undefined,
    addressOnly: false
  };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    const value = args[index + 1];

    if (argument === '--address-only') options.addressOnly = true;
    else if ((argument === '--state' || argument === '--env-file') && value !== undefined) {
      options[argument === '--state' ? 'state' : 'envFile'] = value;
      index += 1;
    } else throw new UsageError(usage);
  }

  return options;
}

async function bus(action: string | undefined, args: string[]) {
  const { state, envFile, addressOnly } = busOptions(args);

  if (action === 'stop') {
    await stop(state);

    return 0;
  }

  if (action !== 'ensure' && action !== 'status') throw new UsageError(usage);

  const current = await (action === 'ensure' ? ensure(state, envFile) : status(state));

  console.log(addressOnly ? current.address : JSON.stringify(current));

  return current.dbus ? 0 : 1;
}

async function main([command, first, ...rest]: string[]) {
  if (command === 'dbus') return bus(first, rest);

  if (command !== 'wait-exit' || first === undefined || !/^-?\d+$/.test(first) || rest.length > 0)
    throw new UsageError(usage);

  return (await waitExit(Number(first))) ? 0 : 1;
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(error instanceof UsageError ? 2 : 1);
  }
}
