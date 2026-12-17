import { spawnSync } from 'node:child_process'

// Windows PowerShell 5 cannot load PowerShell 7 modules inherited from a parent.
// Let Windows PowerShell construct its own default module search path.
export function dpapi(value, decrypt = false) {
  if (process.platform !== 'win32') throw new Error('Secure session storage requires Windows.')
  const command = decrypt
    ? '$ErrorActionPreference="Stop"; $s=[Console]::In.ReadToEnd()|ConvertTo-SecureString; $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Console]::Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($p))} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p)}'
    : '$ErrorActionPreference="Stop"; $s=[Console]::In.ReadToEnd()|ConvertTo-SecureString -AsPlainText -Force; [Console]::Write(($s|ConvertFrom-SecureString))'
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'psmodulepath'))
  const result = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',command],
    { input:value, encoding:'utf8', windowsHide:true, timeout:15000, env })
  if (result.status !== 0 || !result.stdout) throw new Error('Windows secure storage failed.')
  return result.stdout.trim()
}
