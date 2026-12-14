# One-time setup of the GenMemory AI service (Windows PowerShell).
# Creates .venv, installs CPU PyTorch + all libraries and downloads the model weights (~2.5 GB).
# Run from this folder:  powershell -ExecutionPolicy Bypass -File setup.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Test-Path .venv)) { py -3 -m venv .venv }
$py = '.venv\Scripts\python'
& $py -m pip install --upgrade pip
& $py -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu

# basicsr 1.4.2's setup.py reads its version via exec()+locals(), which fails on Python 3.13.
# Build it from source with a one-line fix to that function (skipped when it is installed).
$ErrorActionPreference = 'Continue'
& $py -m pip show basicsr *> $null
$hasBasicsr = $LASTEXITCODE -eq 0
$ErrorActionPreference = 'Stop'
if (-not $hasBasicsr) {
  $tmp = Join-Path $env:TEMP 'basicsr-build'
  New-Item -ItemType Directory -Force $tmp | Out-Null
  & $py -c "import json,urllib.request,sys; u=[f['url'] for f in json.load(urllib.request.urlopen('https://pypi.org/pypi/basicsr/1.4.2/json'))['urls'] if f['packagetype']=='sdist'][0]; urllib.request.urlretrieve(u, sys.argv[1])" "$tmp\basicsr.tar.gz"
  tar -xzf "$tmp\basicsr.tar.gz" -C $tmp
  $setup = "$tmp\basicsr-1.4.2\setup.py"
  $code = [IO.File]::ReadAllText($setup)
  $code = $code.Replace("        exec(compile(f.read(), version_file, 'exec'))`n    return locals()['__version__']",
                        "        ns = {}`n        exec(compile(f.read(), version_file, 'exec'), ns)`n    return ns['__version__']")
  [IO.File]::WriteAllText($setup, $code)
  & $py -m pip install "$tmp\basicsr-1.4.2"
}

& $py -m pip install -r requirements.txt
& $py download_weights.py
Write-Host 'Setup complete. Start the service with: .venv\Scripts\python main.py'
