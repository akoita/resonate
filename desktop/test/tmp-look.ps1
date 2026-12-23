New-Item -ItemType Directory -Force look | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type @"
using System; using System.Runtime.InteropServices;
public class M {
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint f,int x,int y,uint d,UIntPtr e);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }
"@
[M]::SetProcessDPIAware() | Out-Null
function Shot($n) { $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save("$PWD\look\$n.png") }
"session $((Get-Process -Id $PID).SessionId); explorer: $((Get-Process explorer -ErrorAction SilentlyContinue).SessionId)"
if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer; Start-Sleep 8 }
Set-Content look\wpf.ps1 @'
Add-Type -AssemblyName PresentationFramework
[xml]$x='<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="WPFControl" Width="600" Height="400" Background="Navy"><Window.TaskbarItemInfo><TaskbarItemInfo ThumbnailClipMargin="200,100,200,100"><TaskbarItemInfo.ThumbButtonInfos><ThumbButtonInfo Description="A"/><ThumbButtonInfo Description="B"/></TaskbarItemInfo.ThumbButtonInfos></TaskbarItemInfo></Window.TaskbarItemInfo><Border Width="200" Height="150" Background="Orange"/></Window>'
$w=[Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $x))
$g=New-Object Windows.Media.GeometryDrawing ([Windows.Media.Brushes]::Red),$null,(New-Object Windows.Media.RectangleGeometry (New-Object Windows.Rect 0,0,16,16))
foreach($b in $w.TaskbarItemInfo.ThumbButtonInfos){$b.ImageSource=New-Object Windows.Media.DrawingImage $g}
$w.ShowDialog()
'@
$c = Start-Process -PassThru powershell -ArgumentList "-STA -WindowStyle Hidden -ExecutionPolicy Bypass -File look\wpf.ps1"
Start-Sleep 7
$p = Start-Process -PassThru -NoNewWindow node_modules\electron\dist\electron.exe -ArgumentList "test/tmp-look.cjs"
for ($i=0; $i -lt 90 -and -not (Test-Path look\ready); $i++) { Start-Sleep 1 }
Shot "0-window"
function Find-Icon($name) {
  $A=[System.Windows.Automation.AutomationElement]
  $bar=$A::RootElement.FindFirst('Children',(New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty,'Shell_TrayWnd')))
  if (-not $bar) { Write-Host "no taskbar"; return $null }
  $found=$null
  foreach ($e in $bar.FindAll('Descendants',[System.Windows.Automation.Condition]::TrueCondition)) {
    $r=$e.Current.BoundingRectangle; Write-Host "$($e.Current.ClassName) | $($e.Current.Name) | $r"
    if (-not $found -and $e.Current.Name -match $name) { $found=$r } }
  return $found }
function Hover($r) { $x=[int]($r.X+$r.Width/2); $y=[int]($r.Y+$r.Height/2); [M]::SetCursorPos($x-3,$y-300)|Out-Null; Start-Sleep 1; for($k=-3;$k -le 0;$k++){[M]::SetCursorPos($x+$k,$y)|Out-Null; [M]::mouse_event(1,1,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 120}; Start-Sleep 3 }
$c1 = Find-Icon 'WPF|PowerShell'
if ($c1) { Hover $c1; Shot "0b-wpf" }
$r = New-Object System.Windows.Rect 664,728,48,40
if ($r) { Hover $r; Shot "0c-both" }
New-Item look\plain | Out-Null; Start-Sleep 2
$r = New-Object System.Windows.Rect 664,728,48,40
if ($r) {
  Hover $r; Shot "1-hover"
  New-Item look\clip | Out-Null; Start-Sleep 1; Hover $r; Shot "1b-clip-again"
  New-Item look\minimize | Out-Null; Start-Sleep 2; Hover $r; Shot "2-hover-minimized"
  New-Item look\pause | Out-Null; Start-Sleep 1; Hover $r; Shot "3-paused"
  [M]::mouse_event(8,0,0,0,[UIntPtr]::Zero); [M]::mouse_event(16,0,0,0,[UIntPtr]::Zero); Start-Sleep 3; Shot "4-right-click"
}
Stop-Process -Id $p.Id -Force

# The pictures also go to the log, as text.
Get-ChildItem look\*.png | ForEach-Object {
  $i=[System.Drawing.Image]::FromFile($_.FullName); $m=New-Object System.IO.MemoryStream
  $i.Save($m,[System.Drawing.Imaging.ImageFormat]::Jpeg); $t=[Convert]::ToBase64String($m.ToArray())
  for($k=0;$k -lt $t.Length;$k+=1000){ Write-Host "PIC $($_.BaseName) $($t.Substring($k,[Math]::Min(1000,$t.Length-$k)))" } }
