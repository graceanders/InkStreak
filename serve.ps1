# Tiny static file server for local testing of www/ (no Node or Python needed).
$root = Join-Path $PSScriptRoot 'www'
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add('http://localhost:8099/')
$l.Start()
Write-Host "Serving $root on http://localhost:8099/"
$types = @{ '.html'='text/html'; '.js'='text/javascript'; '.css'='text/css'; '.png'='image/png'; '.webmanifest'='application/json' }
while ($l.IsListening) {
  $c = $l.GetContext()
  $p = $c.Request.Url.LocalPath
  if ($p -eq '/') { $p = '/index.html' }
  $f = Join-Path $root $p.TrimStart('/')
  if ((Test-Path $f -PathType Leaf) -and ((Resolve-Path $f).Path.StartsWith($root))) {
    $b = [IO.File]::ReadAllBytes($f)
    $c.Response.ContentType = $types[[IO.Path]::GetExtension($f)]
    $c.Response.Headers.Add('Cache-Control', 'no-store')
    $c.Response.OutputStream.Write($b, 0, $b.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}
