import { execFile } from 'node:child_process';
import { join } from 'node:path';

export const SANDBOX_TOOLS = ['read', 'grep', 'glob', 'write', 'edit', 'task', 'wait', 'ask', 'todo'];

export const SANDBOX_SETTINGS = {
  bash: { enabled: false, direnv: 'off' },
  eval: { py: false, js: false, autoProvision: false },
  launch: { enabled: false },
  debug: { enabled: false },
  lsp: { enabled: false, formatOnWrite: false, diagnosticsOnEdit: false },
  git: { enabled: false },
  edit: { mode: 'sloppy' },
  checkpoint: { enabled: false },
};

export const SANDBOX_TOOL = {
  name: 'sandbox_command',
  label: 'Isolated command',
  description:
    'Run one Windows cmd.exe command in a fresh network-isolated AppContainer, starting in System32. No persistent shell, no access to private project files. Use read/edit/write for project files. Timeout 60 seconds.',
  loadMode: 'essential',
  parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'], additionalProperties: false },
};

// The broker is fixed code, never an agent-supplied PowerShell expression. The child is born in
// a zero-capability AppContainer and a kill-on-close job. No firewall rule or project ACL is changed.
const broker = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class ArkrideCommand {
    [StructLayout(LayoutKind.Sequential)]
    struct Startup {
        public int cb;
        public IntPtr reserved, desktop, title;
        public int x, y, width, height, cols, rows, fill, flags;
        public short show, reservedSize;
        public IntPtr reservedBytes, stdin, stdout, stderr, attributes;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo { public IntPtr process, thread; public int pid, tid; }
    [StructLayout(LayoutKind.Sequential)]
    struct Capabilities { public IntPtr sid, capabilities; public int count, reserved; }
    [StructLayout(LayoutKind.Sequential)]
    struct JobLimits {
        public long processTime, jobTime;
        public int flags;
        public UIntPtr minWorkingSet, maxWorkingSet;
        public int activeProcesses;
        public UIntPtr affinity;
        public int priority, scheduling;
        public ulong readOps, writeOps, otherOps, readBytes, writeBytes, otherBytes;
        public UIntPtr processMemory, jobMemory, peakProcess, peakJob;
    }
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name, string display, string description, IntPtr capabilities, int count, out IntPtr sid);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, int flags, IntPtr key, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
    [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref JobLimits limits, int size);
    [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr GetStdHandle(int n);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool CreateProcess(string app, StringBuilder args, IntPtr processSecurity, IntPtr threadSecurity, bool inherit, int flags, IntPtr env, string cwd, ref Startup startup, out ProcessInfo result);
    [DllImport("kernel32.dll", SetLastError=true)] static extern int WaitForSingleObject(IntPtr handle, int timeout);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process, out int code);

    static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
    static void Attribute(IntPtr list, int key, object value) {
        int size = Marshal.SizeOf(value);
        var ptr = Marshal.AllocHGlobal(size);
        Marshal.StructureToPtr(value, ptr, false);
        Check(UpdateProcThreadAttribute(list, 0, (IntPtr)key, ptr, (IntPtr)size, IntPtr.Zero, IntPtr.Zero));
    }
    static IntPtr Inherit(int n) {
        var handle = GetStdHandle(n);
        Check(SetHandleInformation(handle, 1, 1));
        return handle;
    }
    public static int Run(string command) {
        // This process hosts exactly one command. Process exit releases the attributes, SID and job.
        var job = CreateJobObject(IntPtr.Zero, null);
        Check(job != IntPtr.Zero);
        var limits = new JobLimits { flags = 0x2000 }; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        Check(SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
        IntPtr size = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref size);
        var list = Marshal.AllocHGlobal(size);
        Check(InitializeProcThreadAttributeList(list, 2, 0, ref size));
        Attribute(list, 0x2000D, job);  // PROC_THREAD_ATTRIBUTE_JOB_LIST
        var startup = new Startup { cb = Marshal.SizeOf(typeof(Startup)), flags = 0x100, stdin = Inherit(-10), stdout = Inherit(-11), stderr = Inherit(-12), attributes = list };
        var cmd = Environment.SystemDirectory + @"\cmd.exe";
        var args = new StringBuilder("\"" + cmd + "\" /d /s /c \"" + command + "\"");
        ProcessInfo info;
        var name = "Arkride." + Guid.NewGuid().ToString("N");
        var caps = new Capabilities();
        Marshal.ThrowExceptionForHR(CreateAppContainerProfile(name, name, name, IntPtr.Zero, 0, out caps.sid));
        try {
            Attribute(list, 0x20009, caps); // PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES
            Check(CreateProcess(cmd, args, IntPtr.Zero, IntPtr.Zero, true, 0x08080000, IntPtr.Zero, Environment.SystemDirectory, ref startup, out info));
        } finally {
            Marshal.ThrowExceptionForHR(DeleteAppContainerProfile(name));
        }
        Check(WaitForSingleObject(info.process, -1) == 0);
        int code;
        Check(GetExitCodeProcess(info.process, out code));
        return code;
    }
}
'@
[Console]::InputEncoding = [Text.Encoding]::UTF8
exit [ArkrideCommand]::Run([Console]::In.ReadToEnd())`;

export function sandboxCommand(command: unknown, signal: AbortSignal): Promise<string> {
  if (process.platform !== 'win32') throw new Error('The Arkride network sandbox requires Windows. No command was run.');
  if (typeof command !== 'string' || !command.trim() || command.includes('\0') || command.length > 8000) throw new Error('Expected a Windows command of 1–8000 characters');
  signal.throwIfAborted();
  const SystemRoot = process.env.SystemRoot!;
  const cwd = join(SystemRoot, 'System32');
  const powershell = join(cwd, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { USERPROFILE, LOCALAPPDATA, APPDATA, TEMP, TMP } = process.env;
  const env = { SystemRoot, WINDIR: SystemRoot, USERPROFILE, LOCALAPPDATA, APPDATA, TEMP, TMP, PATH: cwd, PATHEXT: '.COM;.EXE;.BAT;.CMD', ComSpec: join(cwd, 'cmd.exe') };
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', broker], { cwd, env, windowsHide: true, timeout: 60_000, signal }, (error, stdout, stderr) => {
    if (error) reject(new Error(`Isolated command failed (${error.code ?? 'cancelled'}): ${stderr || stdout || error.name}`));
    else resolve(stdout + stderr);
  });
  child.stdin?.on('error', reject).end(command);
  return promise;
}
