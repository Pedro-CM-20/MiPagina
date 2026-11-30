param(
  [int]$Port = 8080,
  [int]$MaxRequests = 0
)

$ErrorActionPreference = 'Stop'
$rootDir = [System.IO.Path]::GetFullPath($PSScriptRoot)
if (-not $rootDir.EndsWith([System.IO.Path]::DirectorySeparatorChar)) {
  $rootDir += [System.IO.Path]::DirectorySeparatorChar
}

$mimeTypes = @{
  '.html'  = 'text/html; charset=utf-8'
  '.htm'   = 'text/html; charset=utf-8'
  '.css'   = 'text/css; charset=utf-8'
  '.js'    = 'application/javascript; charset=utf-8'
  '.mjs'   = 'application/javascript; charset=utf-8'
  '.json'  = 'application/json; charset=utf-8'
  '.svg'   = 'image/svg+xml'
  '.png'   = 'image/png'
  '.jpg'   = 'image/jpeg'
  '.jpeg'  = 'image/jpeg'
  '.webp'  = 'image/webp'
  '.gif'   = 'image/gif'
  '.ico'   = 'image/x-icon'
  '.woff'  = 'font/woff'
  '.woff2' = 'font/woff2'
  '.txt'   = 'text/plain; charset=utf-8'
}

function Send-HttpResponse {
  param(
    [System.IO.Stream]$Stream,
    [int]$StatusCode,
    [string]$StatusText,
    [string]$ContentType,
    [byte[]]$BodyBytes,
    [bool]$SendBody = $true
  )

  $headerText = "HTTP/1.1 $StatusCode $StatusText`r`n" +
                "Content-Type: $ContentType`r`n" +
                "Content-Length: $($BodyBytes.Length)`r`n" +
                "Cache-Control: no-store`r`n" +
                "Connection: close`r`n`r`n"
  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headerText)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if ($SendBody -and $BodyBytes.Length -gt 0) {
    $Stream.Write($BodyBytes, 0, $BodyBytes.Length)
  }
  $Stream.Flush()
}

$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
Write-Host "HTMLDrop servidor local activo en http://localhost:$Port/ (Ctrl+C para detener)"

$served = 0

try {
  while ($listener.Server.IsBound -and ($MaxRequests -eq 0 -or $served -lt $MaxRequests)) {
    if (-not $listener.Pending()) {
      Start-Sleep -Milliseconds 20
      continue
    }

    $client = $listener.AcceptTcpClient()
    $served++

    try {
      $stream = $client.GetStream()
      $stream.ReadTimeout = 5000
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)

      $requestLine = $reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($requestLine)) {
        continue
      }

      while ($true) {
        $headerLine = $reader.ReadLine()
        if ($null -eq $headerLine -or $headerLine -eq '') { break }
      }

      $parts = $requestLine.Split(' ')
      if ($parts.Length -lt 2) {
        $badBytes = [System.Text.Encoding]::UTF8.GetBytes('400 Bad Request')
        Send-HttpResponse -Stream $stream -StatusCode 400 -StatusText 'Bad Request' -ContentType 'text/plain; charset=utf-8' -BodyBytes $badBytes
        continue
      }

      $method = $parts[0].ToUpperInvariant()
      if ($method -ne 'GET' -and $method -ne 'HEAD') {
        $methodBytes = [System.Text.Encoding]::UTF8.GetBytes('405 Method Not Allowed')
        Send-HttpResponse -Stream $stream -StatusCode 405 -StatusText 'Method Not Allowed' -ContentType 'text/plain; charset=utf-8' -BodyBytes $methodBytes
        continue
      }

      $rawTarget = $parts[1]
      $qIndex = $rawTarget.IndexOf('?')
      if ($qIndex -ge 0) { $rawTarget = $rawTarget.Substring(0, $qIndex) }
      $hIndex = $rawTarget.IndexOf('#')
      if ($hIndex -ge 0) { $rawTarget = $rawTarget.Substring(0, $hIndex) }

      $relPath = [System.Uri]::UnescapeDataString($rawTarget).TrimStart('/')
      if ([string]::IsNullOrWhiteSpace($relPath)) {
        $relPath = 'index.html'
      }

      $candidate = [System.IO.Path]::GetFullPath((Join-Path $rootDir ($relPath -replace '/', [System.IO.Path]::DirectorySeparatorChar)))
      if (-not $candidate.StartsWith($rootDir, [System.StringComparison]::OrdinalIgnoreCase)) {
        $forbiddenBytes = [System.Text.Encoding]::UTF8.GetBytes('403 Forbidden')
        Send-HttpResponse -Stream $stream -StatusCode 403 -StatusText 'Forbidden' -ContentType 'text/plain; charset=utf-8' -BodyBytes $forbiddenBytes -SendBody ($method -eq 'GET')
        continue
      }

      if (Test-Path $candidate -PathType Container) {
        $candidate = Join-Path $candidate 'index.html'
      }

      if (-not (Test-Path $candidate -PathType Leaf)) {
        $notFoundBytes = [System.Text.Encoding]::UTF8.GetBytes('404 Not Found')
        Send-HttpResponse -Stream $stream -StatusCode 404 -StatusText 'Not Found' -ContentType 'text/plain; charset=utf-8' -BodyBytes $notFoundBytes -SendBody ($method -eq 'GET')
        continue
      }

      $ext = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
      $contentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { 'application/octet-stream' }
      $fileBytes = [System.IO.File]::ReadAllBytes($candidate)

      Send-HttpResponse -Stream $stream -StatusCode 200 -StatusText 'OK' -ContentType $contentType -BodyBytes $fileBytes -SendBody ($method -eq 'GET')
    } catch {
      try {
        $errBytes = [System.Text.Encoding]::UTF8.GetBytes('500 Internal Server Error')
        Send-HttpResponse -Stream $stream -StatusCode 500 -StatusText 'Internal Server Error' -ContentType 'text/plain; charset=utf-8' -BodyBytes $errBytes
      } catch {}
    } finally {
      if ($stream) { $stream.Dispose() }
      $client.Close()
    }
  }
} finally {
  $listener.Stop()
}
