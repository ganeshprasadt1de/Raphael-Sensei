using System;
using System.IO;
using System.Diagnostics;
using System.Windows.Forms;
using System.Linq;
class TrayChecks {
 [STAThread] static void Main(string[] args){Shelf.TrayTests(args);}
}
partial class Shelf {
 static bool Listening(){return System.Net.NetworkInformation.IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(x=>x.Port==int.Parse(Environment.GetEnvironmentVariable("TRAY_TEST_PORT")));}
 static void Require(bool ok,string label){if(!ok)throw new Exception(label);}
 public static void TrayTests(string[] args){
  Require(args.Length==1&&Path.GetFullPath(root).TrimEnd('\\')==args[0]&&
      Path.GetFileName(args[0]).StartsWith("tray-check-")&&File.Exists(Path.Combine(root,"fixture.flag")),"Isolated fixture required");
  SetProcessDPIAware();
  Application.EnableVisualStyles();
  Application.SetCompatibleTextRenderingDefault(false);
  StartWorkers();
  try{
   using(var app=new Shelf()){
    app.Show();Application.DoEvents();
    Require(!app.closeToTray,"opt in");
    using(var d=app.SettingsDialog()){
      d.Show(app);Application.DoEvents();
      var box=(CheckBox)d.Controls["closeToTray"];
      Require(!box.Checked,"default");
      box.Checked=true;
      ((Button)d.AcceptButton).PerformClick();
      Require(d.DialogResult==DialogResult.OK,"saved");
    }
    app.Close();
    Require(app.IsDisposed,"normal close");
   }
   Require(File.ReadAllText(Path.Combine(root,"settings.json")).Contains("\"preserved\":true"),"settings lost");
   using(var app=new Shelf()){
    Require(app.closeToTray,"persistence");
    app.Show();Application.DoEvents();
    for(int i=0;i<20;i++){
     app.busy=true;app.Close();Application.DoEvents();
     Require(!app.Visible&&app.tray.Visible&&!app.IsDisposed&&!app.browserServer.HasExited,"background mode");
     app.trayMenu.Items[0].PerformClick();Application.DoEvents();
     Require(app.Visible&&!app.tray.Visible,"restore");
    }
    app.busy=false;
    using(var d=app.SettingsDialog()){
     d.Show(app);Application.DoEvents();
     d.Controls.OfType<Button>().Single(b=>b.Text=="Restore defaults").PerformClick();
     Require(!((CheckBox)d.Controls["closeToTray"]).Checked,"restore defaults");
     d.Close();
    }
    Require(app.closeToTray,"cancel");
    app.Close();
    var until=DateTime.UtcNow.AddSeconds(5);
    while(!Listening()&&DateTime.UtcNow<until)System.Threading.Thread.Sleep(60);
    Require(Listening(),"browser server not listening");
    var pid=app.browserServer.Id;
    using(var parent=RunWorker(new ProcessStartInfo(Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe"),"nested.mjs"){
        WorkingDirectory=root,CreateNoWindow=true,UseShellExecute=false,RedirectStandardOutput=true
    })){
     using(var nested=Process.GetProcessById(int.Parse(parent.StandardOutput.ReadLine()))){
      app.trayMenu.Items[2].PerformClick();Application.DoEvents();
      Require(app.IsDisposed&&!app.tray.Visible,"exit");
      CloseHandle(workers);workers=IntPtr.Zero;
      Require(parent.WaitForExit(3000)&&nested.WaitForExit(3000),"nested worker alive");
     }
    }
    Require(!Listening(),"browser port leaked");
    Require(!Process.GetProcesses().Any(x=>x.Id==pid),"server alive");
   }
   StartWorkers();
   using(var app=new Shelf()){
    app.Show();app.exiting=true;app.Close();
    Require(app.IsDisposed,"update exit");
   }
   Console.WriteLine("Passed");
  }finally{if(workers!=IntPtr.Zero)CloseHandle(workers);}
 }
}
