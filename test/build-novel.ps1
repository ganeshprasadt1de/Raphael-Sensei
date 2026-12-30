# Build from the licensed Japanese section of the Lingo Translate web novel glossary.
$ErrorActionPreference = 'Stop'
$source = 'https://raw.githubusercontent.com/edumartinsrib/web-novel-glossary/16f503af25797372a4d1ad7f76b22b41d633f7c3/glossary.csv'
$rows = (Invoke-RestMethod $source) | ConvertFrom-Csv
# Combined honorific rows have multiple English forms and need the actual speaker.
$terms = $rows | Where-Object { $_.source_language -eq 'ja' -and $_.term -notmatch '/' } |
    ForEach-Object { ,@($_.term, $_.english) }
if (!$terms) { throw 'No Japanese entries in glossary' }
[IO.File]::WriteAllText((Join-Path $PSScriptRoot '../lib/novel-terms.json'), (ConvertTo-Json -InputObject $terms -Compress) + [char]10, [Text.UTF8Encoding]::new($false))
