using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Text;
using System.Diagnostics;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;

[assembly: System.Reflection.AssemblyTitle("Raphael Sensei")]
[assembly: System.Reflection.AssemblyProduct("Raphael Sensei")]
[assembly: System.Reflection.AssemblyInformationalVersion("1.2.4")]
[assembly: System.Reflection.AssemblyVersion("1.2.4.0")]
partial class Shelf : Form {
    const string Brand="Raphael Sensei";
    static readonly string home=AppDomain.CurrentDomain.BaseDirectory;
    static readonly string root=File.Exists(Path.Combine(home,"desktop.mjs")) ? home :
        File.Exists(Path.Combine(home,"MangaLocal","desktop.mjs")) ? Path.Combine(home,"MangaLocal") :
        Path.Combine(home,"Raphael-Sensei");
    static readonly string books=Path.Combine(root,"books");
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static readonly Color teal=Color.FromArgb(41,88,174);
    static Color ink=Color.FromArgb(22,35,62);
    readonly ListBox titles=new ListBox();
    readonly ComboBox mode=new ComboBox();
    string activeBook,activeTitle;
    readonly Dictionary<string,Bitmap> tiles=new Dictionary<string,Bitmap>();
    readonly ComboBox lettering=new ComboBox();
    readonly ListBox chapters=new ListBox();
    readonly Label status=new Label();
    readonly TextBox log=new TextBox();
    readonly Button read=ActionButton("Read",true);
    readonly Button add=ActionButton("Import and translate",true);
    readonly Button editNames=ActionButton("Edit names");
    readonly Button create=ActionButton("New series");
    readonly Button run=ActionButton("Translate pending");
    readonly Button output=ActionButton("Output folder");
    readonly Button input=ActionButton("Input folder");
    readonly Button refresh=ActionButton("Refresh");
    static readonly string BuildVersion="v"+((System.Reflection.AssemblyInformationalVersionAttribute)
        Attribute.GetCustomAttribute(typeof(Shelf).Assembly,typeof(System.Reflection.AssemblyInformationalVersionAttribute))).InformationalVersion;
    readonly Button settingsButton=ActionButton("Settings");
    readonly Button updates=ActionButton("Check for updates");
    bool updating;
    bool UpdateIdle(){
        if(busy||jobs.Count>0||openingFolder||suggesting){
            MessageBox.Show(this,"Wait for the current tasks to finish before installing the update.",Brand);
            return false;
        }
        if(host!=null){
            MessageBox.Show(this,"Stop phone sharing before installing the update.",Brand);
            return false;
        }
        return true;
    }
    async void CheckUpdates(){
        if(updating)return;
        var node=Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe");
        var helper=Path.Combine(root,"lib","update.mjs");
        if(!File.Exists(node)||!File.Exists(helper)){
            MessageBox.Show(this,"Install the full Windows ZIP and run 01_Setup.cmd first.",Brand);return;
        }
        updating=true;updates.Enabled=false;updates.Text="Checking...";
        try{
            bool outer=!String.Equals(Path.GetFullPath(root).TrimEnd('\\'),Path.GetFullPath(home).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);
            var start=new ProcessStartInfo(node,"--use-system-ca lib/update.mjs "+(outer?"outer":"local")){
                WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
                StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
            using(var child=Process.Start(start))
            using(var commands=child.StandardInput){
                var errors=child.StandardError.ReadToEndAsync();
                var version=await child.StandardOutput.ReadLineAsync();
                if(IsDisposed)return;
                if(String.IsNullOrEmpty(version))throw new IOException((await errors).Trim());
                if(version=="current"){
                    MessageBox.Show(this,"You have the latest version of Raphael Sensei.",Brand);return;
                }
                if(!UpdateIdle())return;
                if(MessageBox.Show(this,"Version "+version+" is available on GitHub.\n\nDownload and restart now? Your models, manga, translations and settings will stay in place.",
                    "Update Raphael Sensei",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
                updates.Text="Downloading...";
                commands.WriteLine("download");
                var reply=await child.StandardOutput.ReadLineAsync();
                if(IsDisposed)return;
                if(reply!="ready")throw new IOException((await errors).Trim());
                if(!UpdateIdle())return;
                commands.WriteLine("install");
                commands.Close();
                exiting=true;
                Close();
            }
        }catch(Exception e){
            if(!IsDisposed)MessageBox.Show(this,"Update stopped. "+e.Message,Brand,MessageBoxButtons.OK,MessageBoxIcon.Warning);
        }finally{
            updating=false;
            if(!IsDisposed){updates.Text="Check for updates";updates.Enabled=true;}
        }
    }
    bool busy;
    class Series {
        public string Folder,Title,Cover;
        public override string ToString(){return Title;}
    }
    class Chapter {
        public string Title,Elapsed;
        public string[] Files;
        public override string ToString(){return Title+"     /     "+Files.Length+(Files.Length==1?" page":" pages");}
    }
    Series Selected {get{return titles.SelectedItem as Series;}}
    Chapter Choice {get{return chapters.SelectedItem as Chapter;}}
    static Button ActionButton(string text,bool primary=false){
        var b=new Button{Text=text,AutoSize=true,Height=36,Padding=new Padding(9,4,9,4),
            BackColor=primary?teal:surface,ForeColor=primary?Color.White:ink,FlatStyle=FlatStyle.Flat};
        b.FlatAppearance.BorderColor=primary?teal:Color.LightGray;
        return b;
    }
    static FlowLayoutPanel Row(params Control[] controls){
        var p=new FlowLayoutPanel{Dock=DockStyle.Fill,AutoSize=true,WrapContents=false,Margin=Padding.Empty};
        p.Controls.AddRange(controls);
        return p;
    }
    static Label Caption(string text,float size){
        return new Label{Text=text,AutoSize=true,Font=new Font("Segoe UI",size,FontStyle.Bold),Margin=new Padding(3,8,3,7)};
    }
    static TableLayoutPanel Stack(params Control[] controls){
        var panel=new TableLayoutPanel{ColumnCount=1,RowCount=controls.Length,Dock=DockStyle.Fill};
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        for(int i=0;i<controls.Length;i++){
            panel.RowStyles.Add(controls[i] is ListBox || controls[i] is Panel && !(controls[i] is FlowLayoutPanel)
                ?new RowStyle(SizeType.Percent,100):new RowStyle(SizeType.AutoSize));
            panel.Controls.Add(controls[i],0,i);
        }
        return panel;
    }
    static void Safe(Action action){
        try{action();}catch(Exception ex){MessageBox.Show(ex.Message,Brand,MessageBoxButtons.OK,MessageBoxIcon.Warning);}
    }
    static void RefreshHardware(){
        var node=Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe");
        if(!File.Exists(node)||!File.Exists(Path.Combine(root,@"lib\device.mjs")))return;
        var start=new ProcessStartInfo(node,"lib/device.mjs"){
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true};
        start.EnvironmentVariables["TEMP"]=start.EnvironmentVariables["TMP"]=Directory.CreateDirectory(Path.Combine(root,@"runtime\temp")).FullName;
        using(var check=workers==IntPtr.Zero?Process.Start(start):RunWorker(start)){}
    }
    bool closeToTray,exiting;
    NotifyIcon tray;
    ContextMenuStrip trayMenu;
    FormWindowState lastState=FormWindowState.Normal;
    void RestoreLibrary(){
        if(exiting||IsDisposed)return;
        if(!Visible)Show();
        if(WindowState==FormWindowState.Minimized)WindowState=lastState;
        Activate();
        if(tray!=null)tray.Visible=false;
    }
    void HideLibrary(){
        if(tray==null){
            trayMenu=new ContextMenuStrip();
            trayMenu.Items.Add("Open Main Window",null,(s,e)=>RestoreLibrary());
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add("Exit",null,(s,e)=>{
                if(busy||jobs.Count>0){
                    if(MessageBox.Show("Stop the current translation and discard queued tasks? Saved pages will remain.",
                        Brand,MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
                }
                exiting=true;
                Close();
            });
            tray=new NotifyIcon{Icon=Icon,Text=Brand,ContextMenuStrip=trayMenu};
            tray.MouseClick+=(s,e)=>{if(e.Button==MouseButtons.Left)RestoreLibrary();};
        }
        tray.Visible=true;
        if(pairing!=null&&pairing.Visible)pairing.Hide();
        Hide();
    }
    void ClosingLibrary(object sender,FormClosingEventArgs e){
        if(exiting||e.CloseReason!=CloseReason.UserClosing)return;
        if(closeToTray){
            e.Cancel=true;
            HideLibrary();
        }else if(busy){
            e.Cancel=true;
            MessageBox.Show(this,"Translation is running. Please wait until it finishes.",Brand);
        }
    }
    void ShutdownLibrary(){
        exiting=true;
        if(tray!=null){tray.Visible=false;tray.Dispose();trayMenu.Dispose();}
        var services=new[]{host,browserServer};
        StopPhone();
        if(browserServer!=null)try{browserServer.StandardInput.Close();}catch(IOException){}
        // Let the servers close their HTTP connections and flush reading history.
        var elapsed=Stopwatch.StartNew();
        foreach(var service in services)if(service!=null){
            try{service.WaitForExit(Math.Max(0,1200-(int)elapsed.ElapsedMilliseconds));}
            catch(InvalidOperationException){}
            finally{service.Dispose();}
        }
    }

    // Only app workers join this job. The installer must survive application exit.
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes,string name);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int type,ref JobLimits limits,int size);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION layout for the x64 desktop build.
    [StructLayout(LayoutKind.Explicit,Size=144)]
    struct JobLimits { [FieldOffset(16)] public uint Flags; }
    static IntPtr workers;
    static void StartWorkers(){
        workers=CreateJobObject(IntPtr.Zero,null);
        var limits=new JobLimits{Flags=0x2000}; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if(workers==IntPtr.Zero||!SetInformationJobObject(workers,9,ref limits,Marshal.SizeOf(limits)))
            throw new System.ComponentModel.Win32Exception();
    }
    static void StartWorker(Process child){
        child.Start();
        if(!AssignProcessToJobObject(workers,child.Handle)){
            var error=new System.ComponentModel.Win32Exception();
            if(child.HasExited)return;
            child.Kill();
            throw error;
        }
    }
    static Process RunWorker(ProcessStartInfo start){
        var child=new Process{StartInfo=start};
        try{StartWorker(child);return child;}
        catch{child.Dispose();throw;}
    }
    public Shelf(){
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);Text=Brand;StartPosition=FormStartPosition.CenterScreen;
        Font=new Font("Segoe UI",11);ForeColor=ink;BackColor=Color.FromArgb(244,247,249);
        Padding=new Padding(22);MinimumSize=new Size(780,600);Size=new Size(900,690);
        mode.DropDownStyle=ComboBoxStyle.DropDownList;
        mode.Items.AddRange(new string[]{"Quality","Fast"});
        mode.SelectedIndex=0;
        mode.AccessibleName="Translation mode";
        chapters.IntegralHeight=false;chapters.BorderStyle=BorderStyle.FixedSingle;
        chapters.Font=new Font("Segoe UI",13);chapters.ForeColor=ink;chapters.HorizontalScrollbar=true;
        status.AutoSize=true;status.Margin=new Padding(3,10,3,8);status.ForeColor=teal;
        log.Multiline=true;log.Height=90;log.ReadOnly=true;
        log.BackColor=Color.White;log.ScrollBars=ScrollBars.Vertical;log.Font=new Font("Consolas",10);
        lettering.DropDownStyle=ComboBoxStyle.DropDownList;
        lettering.Width=168;lettering.Margin=new Padding(8,8,3,3);
        lettering.AccessibleName="Lettering for new pages";
        lettering.Items.AddRange(new string[]{"Manga lettering","Classic lettering"});
        lettering.SelectedIndex=0;
        var config=Path.Combine(root,"settings.json");
        if(File.Exists(config)){
            var settings=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(config));
            object value;
            closeToTray=settings.TryGetValue("closeToTray",out value)&&object.Equals(value,true);
            if(settings.TryGetValue("profile",out value)&&Convert.ToString(value)=="fast")mode.SelectedIndex=1;
            if(settings.TryGetValue("lettering",out value)&&Convert.ToString(value)=="classic")lettering.SelectedIndex=1;
        }
        StyleLibrary();
        AttachDeleteMenu(titles,true);
        AttachDeleteMenu(chapters,false);
        phone.Click+=(s,e)=>Safe(Pair);
        sortButton.Click+=(s,e)=>Safe(()=>{
            var old=Choice;
            descending=!descending;sortButton.Text=descending?"Descending":"Ascending";
            Reload();
            if(old!=null)chapters.SelectedItem=chapters.Items.Cast<Chapter>().FirstOrDefault(c=>c.Title==old.Title)??Choice;
        });
        queueButton.Click+=(s,e)=>ShowQueue();QueueStatus();
        Resize+=(s,e)=>{if(WindowState!=FormWindowState.Minimized)lastState=WindowState;};
        titles.SelectedIndexChanged+=(s,e)=>Safe(Reload);
        chapters.SelectedIndexChanged+=(s,e)=>read.Enabled=Choice!=null;
        editNames.Click+=(s,e)=>Safe(EditNames);
        settingsButton.Click+=(s,e)=>Safe(ShowSettings);
        updates.Click+=(s,e)=>CheckUpdates();
        create.Click+=(s,e)=>Safe(NewSeries);
        add.Click+=(s,e)=>Safe(Pick);
        run.Click+=(s,e)=>Safe(()=>Translate(new string[0]));
        input.Click+=(s,e)=>Safe(()=>Open("input"));
        output.Click+=(s,e)=>Safe(()=>Open("output"));
        refresh.Click+=(s,e)=>Safe(()=>LoadBooks(Selected==null?null:Selected.Folder));
        read.Click+=(s,e)=>Safe(Read);
        chapters.DoubleClick+=(s,e)=>Safe(Read);
        chapters.KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Enter)Safe(Read);};
        AllowDrop=true;
        DragEnter+=(s,e)=>e.Effect=e.Data.GetDataPresent(DataFormats.FileDrop)?DragDropEffects.Copy:DragDropEffects.None;
        DragDrop+=(s,e)=>Safe(()=>ImportFiles((string[])e.Data.GetData(DataFormats.FileDrop)));
        FormClosing+=ClosingLibrary;
        if(!File.Exists(Path.Combine(root,"desktop.mjs")))throw new IOException("Extract the Raphael Sensei Windows ZIP and run 01_Setup.cmd first.");
        Directory.CreateDirectory(books);
        Shown+=(s,e)=>{StartBrowser();CheckCovers();if(File.Exists(PairFile))Safe(()=>OpenPhone(true));};
        FormClosed+=(s,e)=>ShutdownLibrary();
        LoadBooks(null);
    }
    void AttachDeleteMenu(ListBox list,bool series){
        var menu=new ContextMenuStrip{ShowImageMargin=false,Font=Font};
        var item=menu.Items.Add(series?"Delete series...":"Delete chapter...");
        if(series){
            var refresh=new ToolStripMenuItem("Refresh context");
            refresh.Padding=new Padding(8,6,8,6);
            refresh.Click+=(s,e)=>Safe(()=>{
                if(item.Tag!=null&&item.Tag==Selected)RefreshContext(Selected);
            });
            menu.Items.Insert(0,refresh);
            menu.Items.Insert(1,new ToolStripSeparator());
        }
        item.Padding=new Padding(8,6,8,6);
        list.Disposed+=(s,e)=>menu.Dispose();
        Action<int,Point> open=(index,location)=>{
            if(index<0||index>=list.Items.Count)return;
            list.SelectedIndex=index;
            list.Focus();
            item.Tag=list.SelectedItem;
            menu.Show(list,location);
        };
        list.MouseUp+=(s,e)=>{
            if(e.Button!=MouseButtons.Right)return;
            int i=list.IndexFromPoint(e.Location);
            if(i>=0&&list.GetItemRectangle(i).Contains(e.Location))open(i,e.Location);
        };
        list.KeyDown+=(s,e)=>{
            if((e.KeyCode==Keys.Apps||e.KeyData==(Keys.Shift|Keys.F10))&&list.SelectedIndex>=0){
                e.SuppressKeyPress=true;
                var r=list.GetItemRectangle(list.SelectedIndex);
                open(list.SelectedIndex,new Point(r.Left+12,r.Top+12));
            }
        };
        item.Click+=(s,e)=>Safe(()=>{
            if(item.Tag!=null&&item.Tag==list.SelectedItem)DeleteSelection(series);
        });
    }
    void DeleteSelection(bool series){
        if(busy||refreshingContext||jobs.Count>0||openingFolder||suggesting||updating||host!=null){
            MessageBox.Show(this,"Finish the current tasks and stop phone sharing before deleting.",Brand);
            return;
        }
        var book=Selected;
        var chapter=Choice;
        if(book==null||(!series&&chapter==null))return;
        var id=Path.GetFileName(book.Folder);
        var action=series?"deleteSeries":"deleteChapter";
        var page=series?null:Path.GetFileName(chapter.Files[0]);
        var title=book.Title+(series?"":"\n"+chapter.Title);
        var preview=SeriesCommand(new {id,action,page});
        if(MessageBox.Show(this,"Permanently delete the following "+(series?"series":"chapter")+"?\n\n"+
            title+"\n\n"+preview["description"]+"\n\nThis skips the Recycle Bin and cannot be undone.",
            series?"Delete series":"Delete chapter",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,
            MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        try{SeriesCommand(new {id,action,page,confirm=preview["token"]});}
        finally{LoadBooks(series?null:book.Folder);}
        status.Text=(series?"Series":"Chapter")+" permanently deleted.";
    }
    static string CoverFile(string dir,string title){
        using(var sha=SHA256.Create()){
            var hash=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(title))).Replace("-","").ToLowerInvariant();
            return Path.Combine(dir,".cache","cover-"+hash.Substring(0,32)+".jpg");
        }
    }
    bool checkingCovers,checkAgain,refreshingContext;
    void RefreshContext(Series book){
        if(busy||checkingCovers||refreshingContext||updating){
            MessageBox.Show(this,"Wait for the current task to finish, then refresh again.",Brand);
            return;
        }
        var id=Path.GetFileName(book.Folder);
        var node=Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe");
        var worker=new System.ComponentModel.BackgroundWorker();
        worker.DoWork+=(s,e)=>{
            var start=new ProcessStartInfo(node,"lib/covers.mjs --refresh "+id){
                WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true
            };
            using(var p=RunWorker(start)){
                var result=p.StandardOutput.ReadToEnd().Trim();
                p.WaitForExit();
                e.Result=result.Length==0?"Could not refresh context.":result;
            }
        };
        worker.RunWorkerCompleted+=(s,e)=>{
            worker.Dispose();
            if(IsDisposed||!IsHandleCreated)return;
            BeginInvoke(new Action(()=>{
                refreshingContext=false;
                if(IsDisposed)return;
                var result=e.Error==null?(string)e.Result:e.Error.Message;
                var current=titles.Items.Cast<Series>().FirstOrDefault(x=>x.Folder==book.Folder&&x.Title==book.Title);
                if(current!=null){
                    var file=CoverFile(current.Folder,current.Title);
                    var output=Path.Combine(current.Folder,"output");
                    current.Cover=File.Exists(file)?file:Directory.Exists(output)?Directory.EnumerateFiles(output,"*.png").OrderBy(n=>SortKey(n)).FirstOrDefault():null;
                    Bitmap old;
                    if(tiles.TryGetValue(book.Folder,out old)){tiles.Remove(book.Folder);old.Dispose();}
                    titles.Invalidate();
                }
                log.AppendText(book.Title+"   "+result+Environment.NewLine);
                if(!busy)status.Text=result;
                if(checkAgain){checkAgain=false;CheckCovers();}
            }));
        };
        refreshingContext=true;
        status.Text="Refreshing context for "+book.Title+"...";
        worker.RunWorkerAsync();
    }
    void CheckCovers(){
        if(!IsHandleCreated||IsDisposed||titles.Items.Count==0||busy)return;
        if(checkingCovers||refreshingContext){checkAgain=true;return;}
        var file=Path.Combine(root,"settings.json");
        var node=Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe");
        if(!File.Exists(file)||!File.Exists(node)||!File.Exists(Path.Combine(root,"lib","covers.mjs")))return;
        try{
            var data=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
            if(!data.ContainsKey("webSearch")||!object.Equals(data["webSearch"],true))return;
            if(titles.Items.Cast<Series>().All(x=>File.Exists(CoverFile(x.Folder,x.Title))))return;
        }catch(Exception e){log.AppendText(e.Message+Environment.NewLine);return;}
        checkingCovers=true;
        var worker=new System.ComponentModel.BackgroundWorker();
        worker.DoWork+=(s,e)=>{
            var start=new ProcessStartInfo(node,"lib/covers.mjs"){
                WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true
            };
            using(var p=RunWorker(start)){
                string id;
                while((id=p.StandardOutput.ReadLine())!=null){
                    if(IsDisposed||!IsHandleCreated)break;
                    string found=id;
                    BeginInvoke(new Action(()=>{
                        var item=titles.Items.Cast<Series>().FirstOrDefault(x=>Path.GetFileName(x.Folder)==found);
                        if(item==null)return;
                        var cover=CoverFile(item.Folder,item.Title);
                        if(!File.Exists(cover))return;
                        item.Cover=cover;
                        Bitmap prior;
                        if(tiles.TryGetValue(item.Folder,out prior)){tiles.Remove(item.Folder);prior.Dispose();}
                        titles.Invalidate();
                    }));
                }
                p.WaitForExit();
            }
        };
        worker.RunWorkerCompleted+=(s,e)=>{
            worker.Dispose();checkingCovers=false;
            if(IsDisposed)return;
            if(e.Error!=null)log.AppendText(e.Error.Message+Environment.NewLine);
            if(checkAgain){checkAgain=false;CheckCovers();}
        };
        worker.RunWorkerAsync();
    }
    void LoadBooks(string preferred){
        titles.Items.Clear();
        foreach(var tile in tiles.Values)tile.Dispose();
        tiles.Clear();
        foreach(var dir in Directory.GetDirectories(books).OrderByDescending(d=>Directory.GetLastWriteTimeUtc(Path.Combine(d,"output")))){
            var id=Path.GetFileName(dir);
            var file=Path.Combine(dir,"series.json");
            if(id=="benchmark"||!Regex.IsMatch(id,@"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$")||!File.Exists(file))continue;
            try{
                var data=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
                string outputDir=Path.Combine(dir,"output");
                var cover=Directory.Exists(outputDir)?Directory.EnumerateFiles(outputDir,"*.png").OrderBy(n=>SortKey(n)).FirstOrDefault():null;
                string title=data.ContainsKey("title")?Convert.ToString(data["title"]):id;
                var cached=CoverFile(dir,title);
                titles.Items.Add(new Series{Folder=dir,Cover=File.Exists(cached)?cached:cover,Title=title});
            }catch(Exception ex){log.AppendText(id+"   "+ex.Message+Environment.NewLine);}
        }
        titles.SelectedItem=titles.Items.Cast<Series>().FirstOrDefault(t=>t.Folder==preferred);
        if(Selected==null&&titles.Items.Count>0)titles.SelectedIndex=0;
        CheckCovers();
        Reload();
    }
    static string SortKey(string name){
        return Regex.Replace(name,@"\d+",m=>m.Value.PadLeft(12,'0'));
    }
    static string GroupName(string file){
        string name=Path.GetFileNameWithoutExtension(file);
        var match=Regex.Match(name,@"^(.*)-[0-9a-f]{12}-\d{4}-[0-9a-f]{7}-(quality|fast)$");
        return (match.Success?match.Groups[1].Value:"Loose pages")+"    ("+
               (name.EndsWith("-fast")?"Fast":"Quality")+")";
    }
    void Reload(){
        try{LoadChapters();}finally{ShowEmptyState();}
    }
    bool descending;
    readonly Button sortButton=ActionButton("Ascending");
    void LoadChapters(){
        var old=Choice;
        ClearCovers();chapters.Items.Clear();
        read.Enabled=false;
        editNames.Enabled=input.Enabled=run.Enabled=Selected!=null;
        output.Enabled=Selected!=null;
        if(!busy)status.Text=Selected==null?"Drop a ZIP, CBZ or image to start.":"Drop a ZIP, CBZ or image here to translate it.";
        if(Selected==null)return;
        var dir=Path.Combine(Selected.Folder,"output");
        if(!Directory.Exists(dir))return;
        var durations=new Dictionary<string,Dictionary<string,object>>();
        var clock=Path.Combine(dir,"chapter-times.json");
        if(File.Exists(clock))try{durations=json.Deserialize<Dictionary<string,Dictionary<string,object>>>(File.ReadAllText(clock));}catch(Exception){}
        var numbers=Numbers(Selected.Folder);
        var groups=Directory.GetFiles(dir,"*.png")
            .Where(f=>Regex.IsMatch(f,@"-(quality|fast)\.png$"))
            .OrderBy(f=>SortKey(Path.GetFileName(f))).GroupBy(f=>new {
                Name=GroupName(f),Archive=Regex.Match(Path.GetFileName(f),@"-([0-9a-f]{12})-\d{4}-[0-9a-f]{7}-(quality|fast)\.png$").Groups[1].Value
            }).OrderBy(g=>ChapterKey(g.Key.Name,numbers),StringComparer.Ordinal).AsEnumerable();
        foreach(var group in descending?groups.Reverse():groups.AsEnumerable()){
            var files=group.Select(f=>{
                var edit=Path.Combine(dir,"edited",Path.GetFileName(f));
                return File.Exists(edit)?edit:f;
            }).ToArray();
            var label=ChapterLabel(group.Key.Name,numbers);
            if(chapters.Items.Cast<Chapter>().Any(c=>c.Title==label))label=group.Key.Name+" "+group.Key.Archive;
            var key=group.Key.Name.Replace("    (Fast)"," (fast)").Replace("    (Quality)"," (quality)");
            Dictionary<string,object> duration;
            var elapsed=durations.TryGetValue(key,out duration)&&duration.ContainsKey("text")?Convert.ToString(duration["text"]):"";
            chapters.Items.Add(new Chapter{Title=label,Files=files,Elapsed=elapsed});
        }
        if(chapters.Items.Count>0){
            string marker=Path.Combine(Selected.Folder,"reading.txt");
            string saved=File.Exists(marker)?File.ReadAllText(marker):"";
            chapters.SelectedItem=chapters.Items.Cast<Chapter>().FirstOrDefault(c=>c.Files.Any(f=>Path.GetFileName(f)==saved))
                ??chapters.Items.Cast<Chapter>().FirstOrDefault(c=>old!=null&&c.Title==old.Title);
            if(Choice==null)chapters.SelectedIndex=descending?0:chapters.Items.Count-1;
        }
    }
    static Dictionary<string,string> SeriesCommand(object request){
        var start=new ProcessStartInfo(Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe"),"lib/series.mjs"){
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
        var serializer=new JavaScriptSerializer();
        using(var p=RunWorker(start)){
            var error=p.StandardError.ReadToEndAsync();
            var bytes=Encoding.UTF8.GetBytes(serializer.Serialize(request));
            p.StandardInput.BaseStream.Write(bytes,0,bytes.Length);
            p.StandardInput.Close();
            var result=p.StandardOutput.ReadToEnd().Trim();
            p.WaitForExit();
            if(p.ExitCode!=0)throw new IOException(error.Result.Trim());
            return serializer.Deserialize<Dictionary<string,string>>(result.Split('\n').Last());
        }
    }
    static string Stem(string group){
        int end=group.LastIndexOf("    (",StringComparison.Ordinal);
        return end<0?group:group.Substring(0,end);
    }
    static string ChapterNumber(string group,Dictionary<string,string> numbers){
        string stem=Stem(group),n;
        if(numbers.TryGetValue(stem,out n))return n;
        return Regex.Match(stem,@"(?:^|[ _.-])(?:chapter|ch)[ _.-]*(\d+(?:[.,_]\d+)*)$",RegexOptions.IgnoreCase).Groups[1].Value.Replace(',','.').Replace('_','.');
    }
    static string ChapterLabel(string group,Dictionary<string,string> numbers){
        var n=ChapterNumber(group,numbers);
        return n==""?group:"Chapter "+n+group.Substring(Stem(group).Length);
    }
    static Dictionary<string,string> Numbers(string folder){
        var info=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(folder,"series.json")));
        return info.ContainsKey("chapterNumbers")?json.Deserialize<Dictionary<string,string>>(json.Serialize(info["chapterNumbers"])):new Dictionary<string,string>();
    }
    static string ChapterKey(string group,Dictionary<string,string> numbers){
        var n=ChapterNumber(group,numbers);
        return n==""?"~"+SortKey(group):SortKey(n)+" "+group;
    }
    void EditNames(){
        var book=Selected;
        if(book==null)return;
        if(busy||openingFolder){MessageBox.Show("Wait for the queue and folder exports to finish before renaming.");return;}
        var group=Choice==null?"":GroupName(Choice.Files[0]);
        using(var dialog=new Form{Text="Edit names",Icon=Icon,Font=Font,BackColor=BackColor,ForeColor=ink,ClientSize=new Size(440,218),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false}){
            var field=new TextBox{Text=book.Title,Left=18,Top=36,Width=400,MaxLength=120,BackColor=surface,ForeColor=ink};
            var number=new TextBox{Left=18,Top=106,Width=180,MaxLength=24,Text=ChapterNumber(group,Numbers(book.Folder)),Enabled=group!=""&&Stem(group)!="Loose pages",BackColor=surface,ForeColor=ink};
            var ok=ActionButton("Save",true);ok.Location=new Point(18,158);ok.DialogResult=DialogResult.OK;
            dialog.Controls.AddRange(new Control[]{new Label{Text="Series name",AutoSize=true,Top=9,Left=18},field,new Label{Text="Selected chapter number",AutoSize=true,Top=78,Left=18},number,ok});
            dialog.AcceptButton=ok;
            if(dialog.ShowDialog(this)!=DialogResult.OK||busy)return;
            var title=field.Text.Trim();
            if(titles.Items.Cast<Series>().Any(s=>s.Folder!=book.Folder&&String.Equals(s.Title,title,StringComparison.OrdinalIgnoreCase)))throw new IOException("That series name is already in use.");
            SeriesCommand(new {id=Path.GetFileName(book.Folder),title=title,stem=number.Enabled?Stem(group):"",number=number.Text.Trim().Replace(',','.')});
            var saved=Choice==null?null:Choice.Files[0];
            LoadBooks(book.Folder);
            if(saved!=null)chapters.SelectedItem=chapters.Items.Cast<Chapter>().FirstOrDefault(c=>c.Files.Contains(saved))??Choice;
            PrepareFolder(book.Folder,"output");
        }
    }
    bool suggesting;
    async void ImportFiles(string[] files){
        if(files.Length==0||suggesting)return;
        suggesting=true;
        var initial=Selected;
        try{
            var file=files[0];bool translate=!busy;
            status.Text="Reading series name...";
            var info=await System.Threading.Tasks.Task.Run(()=>SeriesCommand(new {file=file,translate=translate}));
            if(IsDisposed)return;
            using(var dialog=new Form{Text="Import and translate",Icon=Icon,Font=Font,BackColor=BackColor,ForeColor=ink,ClientSize=new Size(480,164),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false}){
                var field=new ComboBox{Left=16,Top=42,Width=446,MaxLength=120,BackColor=surface,ForeColor=ink};
                foreach(Series s in titles.Items)field.Items.Add(s.Title);
                field.Text=String.IsNullOrWhiteSpace(info["title"])?(initial==null?"":initial.Title):info["title"];
                var ok=ActionButton(busy?"Queue":"Translate",true);ok.Location=new Point(16,98);ok.DialogResult=DialogResult.OK;
                dialog.Controls.AddRange(new Control[]{new Label{Text="Choose or enter a series for "+files.Length+(files.Length==1?" file":" files"),Left=16,Top=12,AutoSize=true},field,ok});
                dialog.AcceptButton=ok;
                if(dialog.ShowDialog(this)!=DialogResult.OK||field.Text.Trim()=="")return;
                ChooseSeries(field.Text.Trim(),info.ContainsKey("source")?info["source"]:"");
                Translate(files,Selected);
            }
        }catch(Exception e){if(!IsDisposed)MessageBox.Show(e.Message);}
        finally{suggesting=false;if(!IsDisposed&&!busy)Reload();}
    }
    void NewSeries(){
        using(var dialog=new Form{Icon=this.Icon,Text=Brand+"   /   New series",Font=Font,ClientSize=new Size(440,136),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false}){
            dialog.BackColor=BackColor;dialog.ForeColor=ink;
            var field=new TextBox{BackColor=surface,ForeColor=ink,Width=390,Left=20,Top=20,MaxLength=120};
            var ok=ActionButton("Create",true);ok.Location=new Point(20,68);ok.DialogResult=DialogResult.OK;
            dialog.Controls.AddRange(new Control[]{field,ok});dialog.AcceptButton=ok;
            if(dialog.ShowDialog(this)!=DialogResult.OK)return;
            var title=field.Text.Trim();
            if(title=="")return;
            ChooseSeries(title,"");
        }
    }
    void ChooseSeries(string title,string source){
            foreach(Series existing in titles.Items)
                if(String.Equals(existing.Title,title,StringComparison.OrdinalIgnoreCase)){titles.SelectedItem=existing;return;}
            var slug=Regex.Replace(title.Normalize(NormalizationForm.FormKD).ToLowerInvariant(),"[^a-z0-9]+","-").Trim('-');
            if(slug=="")slug="series";
            string hash;
            using(var sha=SHA256.Create())hash=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(title))).Replace("-","").ToLowerInvariant().Substring(0,7);
            var dir=Path.Combine(books,slug.Substring(0,Math.Min(42,slug.Length))+"-"+hash);
            var seed=dir;for(int n=2;Directory.Exists(dir);n++)dir=seed+"-"+n;
            foreach(var name in new[]{"input","output","corrections"})Directory.CreateDirectory(Path.Combine(dir,name));
            File.WriteAllText(Path.Combine(dir,"series.json"),json.Serialize(new {title=title,importName=source,notes="",glossary=new {},approved=new {},soundEffects=new {}}));
            LoadBooks(dir);
            PrepareFolder(dir,"input");
    }
    static string PrepareFolder(string folder,string name){
        string node=Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe");
        if(!File.Exists(node))throw new IOException("Run 01_Setup.cmd first.");
        var start=new ProcessStartInfo(node,"lib/open-folder.mjs "+Path.GetFileName(folder)+" "+name){
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
        using(var child=RunWorker(start)){
            var error=child.StandardError.ReadToEndAsync();
            string dir=child.StandardOutput.ReadToEnd().Trim();
            child.WaitForExit();
            if(child.ExitCode!=0||!Directory.Exists(dir))throw new IOException(error.Result.Trim());
            return dir;
        }
    }
    bool openingFolder;
    async void Open(string name){
        if(openingFolder||Selected==null)return;
        var folder=Selected.Folder;
        var button=name=="input"?input:output;
        var label=button.Text;
        openingFolder=true;
        button.Text="Opening...";
        try{
            var action=name=="output"&&activeBook==folder&&busy?"browse":name;
            var dir=await System.Threading.Tasks.Task.Run(()=>PrepareFolder(folder,action));
            if(!IsDisposed)Process.Start(new ProcessStartInfo(dir){UseShellExecute=true});
        }catch(Exception e){if(!IsDisposed)MessageBox.Show(e.Message);}
        finally{openingFolder=false;if(!IsDisposed)button.Text=label;}
    }
    void Pick(){
        using(var d=new OpenFileDialog{Multiselect=true,Filter="Chapters and pages|*.zip;*.cbz;*.jpg;*.jpeg;*.png;*.webp"}){
            if(d.ShowDialog(this)==DialogResult.OK)ImportFiles(d.FileNames);
        }
    }
    sealed class Job {
        public Series Book;
        public string[] Files;
        public string Mode,Style;
        public string Finished,Elapsed;
        public Process Owner;
        public Action<string,bool> Notify;
        public string Label {get{return Book.Title+" / "+(Files.Length==0?"Pending":Path.GetFileName(Files[0]))+" ("+Mode+")";}}
    }
    readonly Queue<Job> jobs=new Queue<Job>();
    Job currentJob;
    readonly Button queueButton=ActionButton("Queue");
    void QueueStatus(){
        queueButton.Text="Queue ("+(jobs.Count+(busy?1:0))+")";
        add.Text=busy?"Add to queue":"Import and translate";
        run.Text=busy?"Queue pending":"Translate pending";
    }
    void ShowQueue(){
        var rows=jobs.Select(j=>j.Label).ToArray();
        MessageBox.Show(this,(busy?"Translating "+currentJob.Label:"Queue is empty.")+
            (rows.Length>0?"\r\n\r\nWaiting\r\n"+String.Join("\r\n",rows):""),"Translation queue");
    }
    void Translate(string[] files,Series remote=null,string requested=null,Process owner=null,Action<string,bool> notify=null){
        if(remote==null&&Selected==null)NewSeries();
        var target=remote??Selected;
        if(target==null)return;
        var profile=requested??(mode.SelectedIndex==1?"fast":"quality");
        var preset=lettering.SelectedIndex==1?"classic":"manga";
        if(remote==null&&files.Length>0&&MessageBox.Show(this,"Queue "+files.Length+" file(s) for "+target.Title+" in "+profile+" mode?","Confirm series",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
        var batches=new List<string[]>();
        var loose=new List<string>();
        foreach(var file in files){
            if(Regex.IsMatch(file,@"\.(zip|cbz)$",RegexOptions.IgnoreCase)){
                if(loose.Count>0){batches.Add(loose.ToArray());loose.Clear();}
                batches.Add(new[]{file});
            }else loose.Add(file);
        }
        if(loose.Count>0||files.Length==0)batches.Add(loose.ToArray());
        foreach(var batch in batches){
            var job=new Job{Book=target,Files=batch,Mode=profile,Style=preset,Owner=owner,Notify=notify};
            jobs.Enqueue(job);
            if(busy)log.AppendText("Queued "+job.Label+Environment.NewLine);
        }
        StartNext();
    }
    void StartNext(){
        while(!busy&&jobs.Count>0){
            currentJob=jobs.Dequeue();
            if(currentJob.Owner!=null&&currentJob.Owner!=host)continue;
            reportPhone=currentJob.Notify;
            try{StartTranslation(currentJob);}
            catch(Exception ex){
                busy=false;
                status.Text="Could not start "+currentJob.Book.Title+". See Activity.";
                log.AppendText(currentJob.Label+"   "+ex.Message+Environment.NewLine);
                if(reportPhone!=null)reportPhone("Failed. See Activity on the computer.",true);
                reportPhone=null;
            }
        }
        QueueStatus();
    }
    void StartTranslation(Job job){
        var target=job.Book;var files=job.Files;var profile=job.Mode;var preset=job.Style;
        bool fast=profile=="fast";
        if(!File.Exists(Path.Combine(target.Folder,"series.json")))throw new IOException("Series unavailable.");
        var rt=Path.Combine(root,@"runtime\node-v24.24.0-win-x64");
        var node=Path.Combine(rt,"node.exe");
        if(!File.Exists(node))throw new IOException("Run 01_Setup.cmd first.");
        var manifest=json.Deserialize<Dictionary<string,Dictionary<string,object>>>(File.ReadAllText(Path.Combine(root,"assets.json")));
        string key=fast?"2B.":"9B.";
        var model=manifest.Keys.First(k=>k.Contains(key));
        var localModel=new FileInfo(Path.Combine(root,"models",model));
        if(!localModel.Exists||localModel.Length!=Convert.ToInt64(manifest[model]["size"])){
            throw new IOException("Run 01_Setup.cmd for "+profile+" mode.");
        }
        activeBook=target.Folder;activeTitle=target.Title;
        var start=new ProcessStartInfo(node,"desktop.mjs "+Path.GetFileName(activeBook)+" "+preset+" "+profile){
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
        var env=start.EnvironmentVariables;
        env["PATH"]=rt+";"+env["PATH"];
        env["TEMP"]=env["TMP"]=Directory.CreateDirectory(Path.Combine(root,@"runtime\temp")).FullName;
        var payload=Encoding.UTF8.GetBytes(json.Serialize(files));
        busy=true;
        if(reportPhone!=null)reportPhone("Translating",false);
        status.Text="Translating into "+target.Title+". You can read saved pages while you wait.";
        log.Visible=true;
        log.AppendText("Starting "+profile+" mode for "+activeTitle+"."+Environment.NewLine);
        var worker=new System.ComponentModel.BackgroundWorker();
        worker.DoWork+=(s,e)=>{
            using(var p=new Process{StartInfo=start}){
                Action<string,bool> line=(data,error)=>{if(data!=null&&!exiting)try{BeginInvoke(new Action(()=>{
                    if(log.TextLength>24000)log.Clear();
                    Report(data,error);
                }));}catch(InvalidOperationException){if(!exiting)throw;}};
                p.OutputDataReceived+=(o,a)=>line(a.Data,false);p.ErrorDataReceived+=(o,a)=>line(a.Data,true);
                StartWorker(p);p.BeginOutputReadLine();p.BeginErrorReadLine();
                using(var stream=p.StandardInput.BaseStream)stream.Write(payload,0,payload.Length);
                p.WaitForExit();e.Result=p.ExitCode;
            }
        };
        worker.RunWorkerCompleted+=(s,e)=>BeginInvoke(new Action(()=>{
            busy=false;
            var current=Selected==null?activeBook:Selected.Folder;
            Safe(()=>LoadBooks(current));
            if(e.Error!=null)log.AppendText(e.Error.Message);
            status.Text=e.Error!=null||(int)e.Result!=0?"Translation stopped. Check the message below.":
                (currentJob.Finished??"Finished processing "+activeTitle+".");
            if(e.Error!=null||(int)e.Result!=0)log.Visible=true;
            if(reportPhone!=null){
                reportPhone(e.Error==null&&(int)e.Result==0?"Finished":"Failed. See Activity on the computer.",true);
                reportPhone=null;
            }
            worker.Dispose();
            StartNext();
        }));
        worker.RunWorkerAsync();
    }
    void Report(string line,bool error){
        if(reportPhone!=null&&line!=null&&line.StartsWith("Page "))reportPhone(line,false);
        if(String.IsNullOrWhiteSpace(line))return;
        if(line.StartsWith("Page ")&&line.Contains(" saved.")){
            if(Selected!=null&&Selected.Folder==activeBook)Safe(Reload);
            status.Text=activeTitle+"   /   "+line;
        }else if(line.StartsWith("Finished ")){
            int at=line.LastIndexOf(" in ",StringComparison.Ordinal);
            if(at>=0)currentJob.Elapsed=line.Substring(at+4).TrimEnd('.');
            currentJob.Finished=activeTitle+" / "+line;
            status.Text=currentJob.Finished;
            if(Selected!=null&&Selected.Folder==activeBook)Safe(Reload);
        }else if(line.StartsWith("Translating "))status.Text=activeTitle+"   /   "+line;
        else if(line.StartsWith("No new pages"))line="All pages already have this translation.";
        else if(line.StartsWith("Place PNG"))line="Import a chapter to start translating.";
        else if(!error&&!line.StartsWith("Series search: ")&&!line.StartsWith("GPU memory: ")&&!line.StartsWith("Hardware: ")&&!line.StartsWith("Translation backend: ")&&!line.StartsWith("Visual review: "))return;
        log.AppendText(line+Environment.NewLine);
    }
    sealed class CanvasPage : Panel {
        public Bitmap Image;
        public Action<int> Turn;
        public Action ToggleTools;
        public Action<int> Percent;
        float zoom=1, dx, dy;
        bool wide, moved;
        Point anchor;
        float startX,startY,slide;
        readonly Timer glide=new Timer{Interval=16};
        public Func<int,string> Neighbor;
        public bool Reverse;
        Bitmap adjacent;
        string adjacentPath;
        int side;
        long lastMove;
        float speed;
        readonly Timer tap=new Timer{Interval=SystemInformation.DoubleClickTime};
        int tapDirection;
        bool CanSlide {get{return Image!=null&&zoom<=1.001&&Width+1>=Image.Width*ScaleForPage();}}
        void ClearSlide(){
            glide.Stop();slide=0;side=0;
            if(adjacent!=null)adjacent.Dispose();
            adjacent=null;adjacentPath=null;
        }
        public CanvasPage(){
            DoubleBuffered=true;Dock=DockStyle.Fill;ResizeRedraw=true;TabStop=true;
            SetStyle(ControlStyles.StandardDoubleClick,true);
            tap.Interval=Math.Min(tap.Interval,300);
            tap.Tick+=(s,e)=>{tap.Stop();if(tapDirection==0)ToggleTools();else Turn(tapDirection);};
            glide.Tick+=(s,e)=>{slide*=.68f;if(Math.Abs(slide)<1)ClearSlide();Invalidate();};
        }
        float ScaleForPage(){
            float width=ClientSize.Width/(float)Image.Width;
            return Math.Max(.001f,wide?width:Math.Min(width,ClientSize.Height/(float)Image.Height))*zoom;
        }
        void UpdateView(){
            if(Image==null)return;
            var k=ScaleForPage();
            float x=Math.Max(0,(k*Image.Width-Width)/2),y=Math.Max(0,(k*Image.Height-Height)/2);
            dx=Math.Min(x,Math.Max(-x,dx));dy=Math.Min(y,Math.Max(-y,dy));
            Cursor=x+y>0?Cursors.Hand:Cursors.Default;
            Percent((int)Math.Round(zoom*100));Invalidate();
        }
        public void Home(bool width){
            tap.Stop();Capture=false;ClearSlide();wide=width;zoom=1;TopOfPage();
        }
        public void ScrollBy(float distance){dy-=distance;UpdateView();}
        public void TopOfPage(){dx=0;dy=float.MaxValue;UpdateView();}
        public void Zoom(float step,int x,int y){
            if(Image==null)return;
            tap.Stop();ClearSlide();var old=zoom;zoom=Math.Max(.5f,Math.Min(8,zoom*step));
            dx=(dx-x)*zoom/old+x;dy=(dy-y)*zoom/old+y;UpdateView();Focus();
        }
        static Bitmap Decode(string file){
            using(var stream=File.OpenRead(file))
            using(var src=System.Drawing.Image.FromStream(stream))return new Bitmap(src);
        }
        public void ReloadImage(string file,bool keep,int direction){
            tap.Stop();
            var fresh=file==adjacentPath&&direction!=0?adjacent:Decode(file);
            if(fresh==adjacent)adjacent=null;
            var old=Image;Image=fresh;
            float offset=slide;
            ClearSlide();
            if(direction!=0&&old!=null&&zoom<=1.001){
                side=Reverse?direction:-direction;
                adjacent=old;slide=offset-side*Width;glide.Start();
            }else if(old!=null)old.Dispose();
            if(keep)UpdateView();else TopOfPage();
        }
        protected override void OnPaint(PaintEventArgs e){
            if(Image==null)return;
            var k=ScaleForPage();float w=Image.Width*k,h=Image.Height*k;
            e.Graphics.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
            e.Graphics.DrawImage(Image,(Width-w)/2+dx+slide,(Height-h)/2+dy,w,h);
            if(adjacent!=null){
                float aw=Width/(float)adjacent.Width;
                float scale=(wide?aw:Math.Min(aw,Height/(float)adjacent.Height))*zoom;
                float ww=adjacent.Width*scale,hh=adjacent.Height*scale;
                e.Graphics.DrawImage(adjacent,(Width-ww)/2+slide+side*Width,Math.Max(0,(Height-hh)/2),ww,hh);
            }
        }
        protected override void OnResize(EventArgs e){base.OnResize(e);UpdateView();}
        protected override void OnMouseDown(MouseEventArgs e){
            if(e.Button!=MouseButtons.Left){Capture=false;return;}
            tap.Stop();ClearSlide();Focus();speed=0;lastMove=Environment.TickCount;
            if(e.Clicks>=2){
                moved=true;Capture=false;
                if(zoom>1.001||wide)Home(false);
                else Zoom(Math.Max(2,1.4f*Width/(Image.Width*ScaleForPage())),e.X-Width/2,e.Y-Height/2);
                return;
            }
            Capture=true;moved=false;anchor=e.Location;startX=dx;startY=dy;
        }
        protected override void OnMouseMove(MouseEventArgs e){
            if(!Capture)return;
            int x=e.X-anchor.X,y=e.Y-anchor.Y;
            if(!moved&&Math.Abs(x)+Math.Abs(y)<5)return;
            moved=true;dx=startX+x;dy=startY+y;
            if(CanSlide&&Math.Abs(x)>Math.Abs(y)*1.4){
                int wanted=-Math.Sign(x);
                if(side!=wanted){
                    ClearSlide();
                    var f=Neighbor(Reverse?-wanted:wanted);
                    if(f!=null)try{
                        adjacent=Decode(f);adjacentPath=f;side=wanted;
                    }catch(IOException){}catch(ArgumentException){}
                }
                var now=Environment.TickCount;
                speed=(x-slide)/Math.Max(12f,now-lastMove);lastMove=now;
                if(adjacent!=null)slide=Math.Min(Width,Math.Max(-Width,x));
            }else if(slide!=0)ClearSlide();
            UpdateView();
        }
        protected override void OnMouseUp(MouseEventArgs e){
            if(e.Button!=MouseButtons.Left||!Capture)return;
            Capture=false;
            int distance=e.X-anchor.X;
            if(slide!=0){
                bool flick=Environment.TickCount-lastMove<100&&speed*Math.Sign(distance)>.55;
                int delta=Reverse?-side:side;
                glide.Start();
                if(Math.Sign(distance)==-side&&Math.Abs(distance)>(flick?35:Width*.32))Turn(delta);
                return;
            }
            if(!moved&&Math.Abs(distance)+Math.Abs(e.Y-anchor.Y)<5){
                bool center=e.X>=Width*.3&&e.X<=Width*.7;
                if(!center&&!CanSlide)return;
                tapDirection=center?0:(e.X<Width/2?-1:1)*(Reverse?-1:1);tap.Start();
            }
        }
        protected override void OnMouseWheel(MouseEventArgs e){
            if((ModifierKeys&Keys.Shift)==0)Zoom((float)Math.Pow(1.25,e.Delta/120.0),e.X-Width/2,e.Y-Height/2);
            else {dy+=e.Delta;UpdateView();}
        }
        protected override void Dispose(bool disposing){if(disposing){tap.Dispose();ClearSlide();glide.Dispose();if(Image!=null)Image.Dispose();}base.Dispose(disposing);}
    }
    sealed class StripPage : Panel {
        readonly Dictionary<int,Bitmap> images=new Dictionary<int,Bitmap>();
        string[] paths=new string[0];
        double[] starts=new double[0];
        double scroll,pan,scale=1,originY,originX;
        Point anchor;
        int current;
        public Action<int,int> Position;
        public StripPage(){Dock=DockStyle.Fill;DoubleBuffered=true;ResizeRedraw=true;TabStop=true;}
        double PageWidth {get{return Math.Max(1,Width*scale);}}
        void Clear(){foreach(var img in images.Values)img.Dispose();images.Clear();}
        protected override void Dispose(bool disposing){if(disposing)Clear();base.Dispose(disposing);}
        public void LoadPages(string[] list,int pos,bool keep){
            double offset=keep&&starts.Length>0?scroll/PageWidth-starts[current]:0;
            var heights=new double[list.Length+1];
            for(int i=0;i<list.Length;i++){
                using(var f=File.OpenRead(list[i]))
                using(var reader=new BinaryReader(f)){
                    f.Position=16;
                    int w=System.Net.IPAddress.NetworkToHostOrder(reader.ReadInt32());
                    int h=System.Net.IPAddress.NetworkToHostOrder(reader.ReadInt32());
                    if(w<=0||h<=0)throw new IOException("Refresh when the page finishes saving.");
                    heights[i+1]=heights[i]+h/(double)w;
                }
            }
            Clear();paths=list;starts=heights;
            scroll=(starts[pos]+offset)*PageWidth;
            UpdateView();
        }
        public void Go(int index){scroll=starts[index]*PageWidth;UpdateView();}
        void UpdateView(){
            if(paths.Length==0)return;
            scroll=Math.Max(0,Math.Min(scroll,starts[paths.Length]*PageWidth-Height));
            pan=Math.Max(0,Math.Min(pan,PageWidth-Width));
            current=0;
            while(current+1<paths.Length&&starts[current+1]*PageWidth<=scroll+1)current++;
            if(scroll>0&&scroll+Height>=starts[paths.Length]*PageWidth-1)current=paths.Length-1;
            Position(current,(int)Math.Round(scale*100));Invalidate();
        }
        public void Zoom(double factor){Zoom(factor,Width/2,Height/2);}
        void Zoom(double factor,int x,int y){
            double old=PageWidth;
            scale=Math.Min(6,Math.Max(.5,scale*factor));
            scroll=(scroll+y)*PageWidth/old-y;
            pan=(pan+x-Math.Max(0,(Width-old)/2))*PageWidth/old-x;
            UpdateView();Focus();
        }
        public void ScrollBy(double distance){scroll+=distance;UpdateView();}
        public void ResetAt(int i){scale=1;pan=0;Go(i);Focus();}
        public void Reset(){ResetAt(current);}
        int previousWidth;
        protected override void OnResize(EventArgs e){
            base.OnResize(e);
            if(previousWidth>0&&Width>0){scroll*=Width/(double)previousWidth;pan*=Width/(double)previousWidth;}
            if(Width>0){previousWidth=Width;UpdateView();}
        }
        protected override void OnPaint(PaintEventArgs e){
            var used=new HashSet<int>();
            e.Graphics.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            for(int i=0;i<paths.Length;i++){
                int top=(int)Math.Round(starts[i]*PageWidth-scroll);
                if(top>=Height)break;
                int bottom=(int)Math.Round(starts[i+1]*PageWidth-scroll);
                if(bottom<=0)continue;
                used.Add(i);
                Bitmap img;
                if(!images.TryGetValue(i,out img)){
                    try{
                        using(var f=File.OpenRead(paths[i]))
                        using(var original=System.Drawing.Image.FromStream(f))images[i]=img=new Bitmap(original);
                    }catch(Exception){TextRenderer.DrawText(e.Graphics,"Page unavailable. Try Refresh.",Font,new Point(8,Math.Max(0,top)),ForeColor);continue;}
                }
                e.Graphics.DrawImage(img,(int)(Math.Max(0,(Width-PageWidth)/2)-pan),top,(int)Math.Ceiling(PageWidth),bottom-top);
            }
            foreach(int i in images.Keys.Where(i=>!used.Contains(i)).ToArray()){images[i].Dispose();images.Remove(i);}
        }
        protected override void OnMouseWheel(MouseEventArgs e){
            if((ModifierKeys&Keys.Shift)==0)Zoom(Math.Pow(1.25,e.Delta/120.0),e.X,e.Y);
            else {scroll-=e.Delta;UpdateView();}
        }
        protected override void OnMouseDown(MouseEventArgs e){
            if(e.Button!=MouseButtons.Left){Capture=false;return;}
            Focus();
            if(e.Clicks>=2){Capture=false;Zoom(scale>1.01?1/scale:2,e.X,e.Y);return;}
            Capture=true;anchor=e.Location;originY=scroll;originX=pan;
        }
        protected override void OnMouseMove(MouseEventArgs e){
            if(!Capture)return;
            scroll=originY+anchor.Y-e.Y;pan=originX+anchor.X-e.X;UpdateView();
        }
    }

    void Read(){
        if(Choice==null)return;
        var pages=Choice.Files;
        var folder=Selected.Folder;
        var dir=Path.Combine(folder,"output");
        var suffix=pages[0].EndsWith("-fast.png")?"-fast.png":"-quality.png";
        var numbers=Numbers(folder);
        Func<string[]> scanPages=()=>Directory.GetFiles(dir,"*.png")
            .Where(f=>f.EndsWith(suffix))
            .OrderBy(f=>SortKey(Path.GetFileName(f)))
            .GroupBy(GroupName).OrderBy(g=>ChapterKey(g.Key,numbers),StringComparer.Ordinal).SelectMany(g=>g)
            .Select(f=>{var edited=Path.Combine(dir,"edited",Path.GetFileName(f));return File.Exists(edited)?edited:f;}).ToArray();
        var marker=Path.Combine(folder,"reading.txt");
        var last=File.Exists(marker)?File.ReadAllText(marker):"";
        int index=Math.Max(0,Array.FindIndex(pages,f=>Path.GetFileName(f)==last));
        var firstFile=Path.GetFileName(pages[index]);
        pages=scanPages();
        if(pages.Length==0)return;
        index=Math.Max(0,Array.FindIndex(pages,f=>Path.GetFileName(f)==firstFile));
        var title=Selected.Title;
        using(var view=new Form{Icon=this.Icon,Text=Brand+"   /   "+Selected.Title+"   /   "+Choice.Title,Font=Font,WindowState=FormWindowState.Maximized,BackColor=ink,KeyPreview=true,MinimumSize=new Size(650,430)}){
            var prev=ActionButton("Previous");var next=ActionButton("Next");var menu=ActionButton("View");
            var options=new ContextMenuStrip{ShowImageMargin=false,Font=Font};
            var fit=options.Items.Add("Fit width");
            menu.Click+=(s,e)=>options.Show(menu,0,menu.Height);
            view.Disposed+=(s,e)=>options.Dispose();
            var close=ActionButton("Library");var scan=ActionButton("Refresh");
            var reset=ActionButton("Reset");
            var count=Caption("",12);count.ForeColor=Color.White;
            var level=Caption("100%",11);level.ForeColor=Color.White;
            var page=new CanvasPage();
            page.Percent=n=>level.Text=n+"%";
            var strip=new StripPage{Visible=false};
            var change=ActionButton("Continuous");
            var reverse=new ToolStripMenuItem("Right to left"){CheckOnClick=true};
            reverse.CheckedChanged+=(s,e)=>page.Reverse=reverse.Checked;
            options.Items.Add(reverse);
            var theme=options.Items.Add(dark?"Light":"Dark");
            var body=new Panel{Dock=DockStyle.Fill};
            body.Controls.AddRange(new Control[]{page,strip});
            bool continuous=false;
            var tools=Row(close,prev,count,next,scan,change,reset,level,menu);
            tools.Padding=new Padding(5,4,5,4);
            foreach(var item in new Control[]{close,scan})item.Margin=new Padding(3,3,15,3);
            level.Margin=new Padding(8,10,9,3);
            foreach(var button in tools.Controls.OfType<Button>()){
                button.MinimumSize=new Size(42,38);button.Size=new Size(42,38);button.Padding=new Padding(6,3,6,3);
            }
            tools.WrapContents=true;
            page.ToggleTools=()=>tools.Visible=!tools.Visible;
            page.ContextMenuStrip=strip.ContextMenuStrip=options;
            options.Items.Add("Reset",null,(s,e)=>{tools.Visible=true;reset.PerformClick();});
            view.Controls.Add(Stack(tools,body));
            Action colors=()=>{
                view.BackColor=dark?Color.FromArgb(13,20,34):Color.FromArgb(232,238,248);
                count.ForeColor=level.ForeColor=strip.ForeColor=ink;
                foreach(var button in tools.Controls.OfType<Button>()){
                    button.BackColor=surface;button.ForeColor=ink;button.FlatAppearance.BorderColor=edge;
                }
                options.BackColor=surface;options.ForeColor=ink;
                theme.Text=dark?"Light":"Dark";
            };
            colors();theme.Click+=(s,e)=>{ToggleTheme();colors();};
            int first=-1,end=-1;
            Action position=()=>{
                if(first<0||index<first||index>=end){
                    string group=GroupName(pages[index]);
                    first=index;end=index+1;
                    while(first>0&&GroupName(pages[first-1])==group)first--;
                    while(end<pages.Length&&GroupName(pages[end])==group)end++;
                    view.Text=Brand+"   /   "+title+"   /   "+ChapterLabel(group,numbers);
                }
                count.Text=(index-first+1)+" / "+(end-first);
                prev.Enabled=index>0;next.Enabled=index<pages.Length-1;
            };
            page.Neighbor=d=>index+d>=0&&index+d<pages.Length?pages[index+d]:null;
            strip.Position=(i,z)=>{index=i;level.Text=z+"%";position();};
            Action<int,bool> show=(delta,rescan)=>Safe(()=>{
                var list=pages;
                int pos=Math.Min(pages.Length-1,Math.Max(0,index+delta));
                var current=Path.GetFileName(pages[index]);
                if(rescan){
                    list=scanPages();first=-1;
                    if(list.Length==0)throw new IOException("This chapter has no saved pages.");
                    pos=Array.FindIndex(list,f=>Path.GetFileName(f)==current);
                    if(pos<0)pos=Math.Min(index,list.Length-1);
                }
                if(continuous){
                    if(!rescan&&delta!=0)strip.Go(pos);
                    else {
                        var old=pages;pages=list;
                        try{strip.LoadPages(list,pos,rescan&&Path.GetFileName(list[pos])==current);}
                        catch{pages=old;throw;}
                    }
                    strip.Focus();return;
                }
                page.ReloadImage(list[pos],rescan&&Path.GetFileName(list[pos])==current,rescan?0:Math.Sign(pos-index));
                pages=list;index=pos;
                position();page.Focus();
            });
            page.Turn=d=>show(d,false);
            change.Click+=(s,e)=>Safe(()=>{
                if(!continuous){
                    int target=index;page.Home(false);strip.LoadPages(pages,target,false);strip.ResetAt(target);
                }
                continuous=!continuous;fit.Visible=!continuous;strip.Visible=continuous;page.Visible=!continuous;
                change.Text=continuous?"Single page":"Continuous";
                if(continuous)strip.Focus();else show(0,false);
            });
            Action<float> zoomBy=step=>{if(continuous)strip.Zoom(step);else page.Zoom(step,0,0);};
            prev.Click+=(s,e)=>show(-1,false);next.Click+=(s,e)=>show(1,false);
            scan.Click+=(s,e)=>show(0,true);
            fit.Click+=(s,e)=>{if(continuous)strip.Reset();else{page.Home(true);page.Focus();}};
            reset.Click+=(s,e)=>{tools.Visible=true;page.Home(false);if(continuous)strip.Reset();else page.Focus();};
            close.Click+=(s,e)=>view.Close();
            view.KeyDown+=(s,e)=>{
                if(e.KeyCode==Keys.Escape)view.Close();
                else if(e.KeyCode==Keys.Up||e.KeyCode==Keys.Down){
                    int sign=e.KeyCode==Keys.Up?-1:1;
                    if(continuous)strip.ScrollBy(sign*strip.Height*.75);else page.ScrollBy(sign*page.Height*.75f);
                }
                else if(e.KeyCode==Keys.Home)show(first-index,false);
                else if(e.KeyCode==Keys.End)show(end-1-index,false);
                else if(e.KeyCode==Keys.Right||e.KeyCode==Keys.Left)show((e.KeyCode==Keys.Right?1:-1)*(page.Reverse?-1:1),false);
                else if(e.KeyCode==Keys.PageDown||e.KeyCode==Keys.Space)show(e.Shift?-1:1,false);
                else if(e.KeyCode==Keys.PageUp)show(-1,false);
                else if(e.KeyCode==Keys.F5)show(0,true);
                else if(e.KeyCode==Keys.Oemplus||e.KeyCode==Keys.Add)zoomBy(1.25f);
                else if(e.KeyCode==Keys.OemMinus||e.KeyCode==Keys.Subtract)zoomBy(.8f);
                else if(e.KeyCode==Keys.D0||e.KeyCode==Keys.NumPad0){tools.Visible=true;reset.PerformClick();}
                else return;
                e.SuppressKeyPress=true;
            };
            view.Shown+=(s,e)=>show(0,false);
            view.ShowDialog(this);
            if(page.Image!=null)File.WriteAllText(marker,Path.GetFileName(pages[index]));
        }
    }
    readonly Button phone=ActionButton("Phone");
    Process host;
    Form pairing;
    Action<string,bool> reportPhone;
    Process browserServer;
    void StartBrowser(){
        try{
            var node=Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe");
            var launch=new ProcessStartInfo(node,"lib/phone.mjs --browser"){
                WorkingDirectory=root,CreateNoWindow=true,UseShellExecute=false,RedirectStandardInput=true
            };
            browserServer=RunWorker(launch);
            var sync=new ProcessStartInfo(node,"lib/extension-update.mjs"){
                WorkingDirectory=root,CreateNoWindow=true,UseShellExecute=false,RedirectStandardError=true
            };
            var updater=new Process{StartInfo=sync};
            updater.ErrorDataReceived+=(s,e)=>{
                if(e.Data!=null && IsHandleCreated && !IsDisposed)try{BeginInvoke((Action)(()=>log.AppendText(e.Data+Environment.NewLine)));}catch(InvalidOperationException){}
            };
            updater.Start();updater.BeginErrorReadLine();
            browserServer.Exited+=(s,e)=>{
                if(IsHandleCreated&&!IsDisposed)try{BeginInvoke((Action)(()=>log.AppendText("Browser connection unavailable. Check local port 47836."+Environment.NewLine)));}catch(InvalidOperationException){}
            };
            browserServer.EnableRaisingEvents=true;
        }catch(Exception e){log.AppendText(e.Message+Environment.NewLine);}
    }
    void StopPhone(){
        var keep=jobs.Where(j=>j.Owner==null).ToArray();
        jobs.Clear();foreach(var job in keep)jobs.Enqueue(job);
        QueueStatus();
        if(host!=null){
            try{host.StandardInput.Close();}catch{}
            host=null;
        }
        phone.Text="Phone";
    }
    void SendPhone(Process p,string id,string status,bool done){
        if(p!=host)return;
        try{p.StandardInput.WriteLine(json.Serialize(new {id=id,status=status,done=done,elapsed=status=="Finished"?currentJob.Elapsed:null}));}catch(IOException){}
    }
    void ReceivePhone(Process p,Dictionary<string,string> request){
        if(!titles.Items.Cast<Series>().Any(t=>Path.GetFileName(t.Folder)==request["book"]))LoadBooks(Selected==null?null:Selected.Folder);
        var series=titles.Items.Cast<Series>().FirstOrDefault(t=>Path.GetFileName(t.Folder)==request["book"]);
        if(series==null){SendPhone(p,request["id"],"Refresh the desktop library.",true);return;}
        Translate(new[]{request["file"]},series,request["mode"],p,(message,done)=>SendPhone(p,request["id"],message,done));
    }
    static readonly string PairFile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"RaphaelSensei","extension-pair.bin");
    static string NetworkId(string ip){
        foreach(var n in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces()){
            if(n.OperationalStatus!=System.Net.NetworkInformation.OperationalStatus.Up)continue;
            var props=n.GetIPProperties();
            if(!props.UnicastAddresses.Any(a=>a.Address.ToString()==ip))continue;
            var gateway=props.GatewayAddresses.FirstOrDefault(g=>g.Address.AddressFamily==System.Net.Sockets.AddressFamily.InterNetwork);
            if(gateway!=null)return n.Id+"|"+ip+"|"+gateway.Address;
        }
        return "";
    }
    void Pair(){OpenPhone(false);}
    void OpenPhone(bool automatic){
        if(pairing!=null){pairing.Show();pairing.Activate();return;}
        string saved="",secret="";
        if(File.Exists(PairFile)){
            try{
                var data=Encoding.UTF8.GetString(System.Security.Cryptography.ProtectedData.Unprotect(File.ReadAllBytes(PairFile),null,System.Security.Cryptography.DataProtectionScope.CurrentUser)).Split('\n');
                if(data.Length==2&&Regex.IsMatch(data[1],@"^[a-f0-9]{32}$")){saved=data[0];secret=data[1];}
            }catch(System.Security.Cryptography.CryptographicException){}
        }
        var dialog=new Form{Text="Phone and tablet",Icon=Icon,Font=Font,ClientSize=new Size(490,592),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false};
        pairing=dialog;dialog.BackColor=BackColor;dialog.ForeColor=ink;
        var addresses=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList};
        foreach(var nic in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces().Where(n=>n.OperationalStatus==System.Net.NetworkInformation.OperationalStatus.Up).OrderBy(n=>n.NetworkInterfaceType==System.Net.NetworkInformation.NetworkInterfaceType.Wireless80211?0:1)){
            foreach(var item in nic.GetIPProperties().UnicastAddresses){
                var ip=item.Address.ToString();
                if(item.Address.AddressFamily==System.Net.Sockets.AddressFamily.InterNetwork&&Regex.IsMatch(ip,@"^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)"))addresses.Items.Add(ip+"   "+nic.Name);
            }
        }
        addresses.Items.Add("127.0.0.1   This computer only");addresses.SelectedIndex=0;
        var remember=new CheckBox{Text="Auto connect extensions when the app starts",Checked=secret!=""};
        remember.SetBounds(18,530,457,36);dialog.Controls.Add(remember);
        var matched=false;
        for(int i=0;i<addresses.Items.Count&&saved!="";i++){
            if(NetworkId(addresses.Items[i].ToString().Split(' ')[0])==saved){addresses.SelectedIndex=i;matched=true;break;}
        }
        if(automatic&&!matched){pairing=null;dialog.Dispose();return;}
        var help=new Label{Text="Use trusted home WiFi. Anyone with this link can read and upload. HTTP traffic is unencrypted."};
        var toggle=ActionButton("Start sharing",true);
        var qr=new PictureBox{SizeMode=PictureBoxSizeMode.CenterImage,BackColor=Color.White};
        var link=new TextBox{ReadOnly=true};
        var copy=ActionButton("Copy link");
        var detail=new Label{Text="Select your network and start sharing."};
        help.SetBounds(18,12,455,54);addresses.SetBounds(18,70,275,32);toggle.Location=new Point(306,63);
        qr.SetBounds(94,117,302,302);link.SetBounds(18,434,333,32);copy.Location=new Point(358,427);detail.SetBounds(18,479,460,52);
        dialog.Controls.AddRange(new Control[]{help,addresses,toggle,qr,link,copy,detail});
        var guide=new Label{Text="1. Start sharing on your laptop.\n\n2. Copy the extension link below. Paste it into Raphael Sensei settings in Firefox on your phone.\n\n3. Select Connect. Firefox remembers this laptop while its network address stays the same.\n\nStop sharing to forget paired extensions.",TextAlign=ContentAlignment.MiddleLeft};
        guide.SetBounds(22,112,448,304);dialog.Controls.Add(guide);
        Action sharingView=()=>{
            guide.Visible=remember.Checked;qr.Visible=!remember.Checked;
            help.Text=remember.Checked?"Use trusted home WiFi. Paired extensions can translate and save progress. HTTP is unencrypted.":"Use trusted home WiFi. Anyone with this link can read and upload. HTTP traffic is unencrypted.";
        };
        remember.CheckedChanged+=(s,e)=>sharingView();sharingView();
        copy.Click+=(s,e)=>{if(link.TextLength>0)Safe(()=>Clipboard.SetText(link.Text));};
        Action stop=()=>{
            StopPhone();toggle.Text="Start sharing";addresses.Enabled=true;remember.Enabled=true;link.Clear();
            if(qr.Image!=null){qr.Image.Dispose();qr.Image=null;}
            detail.Text="Sharing stopped. Check pending uploads before trying again.";
        };
        Action startSharing=()=>Safe(()=>{
            if(host!=null){stop();secret="";saved="";if(File.Exists(PairFile))File.Delete(PairFile);detail.Text="Sharing stopped. Saved pairing removed.";return;}
            var rt=Path.Combine(root,@"runtime\node-v24.24.0-win-x64");
            var start=new ProcessStartInfo(Path.Combine(rt,"node.exe"),"lib/phone.mjs "+addresses.Text.Split(' ')[0]){
                WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
                RedirectStandardOutput=true,StandardOutputEncoding=Encoding.UTF8};
            var ip=addresses.Text.Split(' ')[0];
            if(remember.Checked){
                var network=NetworkId(ip);
                if(network==""){detail.Text="Select a home network with a gateway.";return;}
                if(secret==""||network!=saved){
                    var bytes=new byte[16];
                    using(var rng=System.Security.Cryptography.RandomNumberGenerator.Create())rng.GetBytes(bytes);
                    secret=BitConverter.ToString(bytes).Replace("-","").ToLowerInvariant();
                    saved=network;
                }
                start.EnvironmentVariables["RAPHAEL_PHONE_PAIR"]=secret;
            }else if(File.Exists(PairFile)){File.Delete(PairFile);secret="";saved="";}
            var p=new Process{StartInfo=start,EnableRaisingEvents=true};
            p.OutputDataReceived+=(o,a)=>{
                if(a.Data==null||exiting||IsDisposed||!IsHandleCreated)return;
                BeginInvoke(new Action(()=>Safe(()=>{
                    if(host!=p)return;
                    var msg=json.Deserialize<Dictionary<string,string>>(a.Data);
                    if(msg.ContainsKey("error")){stop();detail.Text=msg["error"];return;}
                    if(msg.ContainsKey("created")){LoadBooks(Selected==null?null:Selected.Folder);return;}
                    if(msg.ContainsKey("book")){ReceivePhone(p,msg);return;}
                    if(msg.ContainsKey("ready")){
                        if(!automatic){
                            Directory.CreateDirectory(Path.GetDirectoryName(PairFile));
                            File.WriteAllBytes(PairFile,System.Security.Cryptography.ProtectedData.Protect(Encoding.UTF8.GetBytes(saved+"\n"+secret),null,System.Security.Cryptography.DataProtectionScope.CurrentUser));
                        }
                        link.Text="http://"+ip+":47837/pair#"+secret;
                        detail.Text="Paste this link once in extension settings. Stop sharing removes this pairing.";
                        return;
                    }
                    link.Text=msg["link"];detail.Text="Scan on the same WiFi. Close this window to keep sharing. Use Stop sharing to disconnect.";
                    if(msg["qr"]==""){detail.Text="Open the copied link on your other device.";return;}
                    var rows=msg["qr"].Split('/');int unit=300/(rows.Length+8);
                    var img=new Bitmap(unit*(rows.Length+8),unit*(rows.Length+8));
                    using(var g=Graphics.FromImage(img)){
                        g.Clear(Color.White);
                        for(int y=0;y<rows.Length;y++)for(int x=0;x<rows.Length;x++)
                            if(rows[y][x]=='1')g.FillRectangle(Brushes.Black,(x+4)*unit,(y+4)*unit,unit,unit);
                    }
                    qr.Image=img;
                })));
            };
            p.Exited+=(o,a)=>{
                if(!exiting&&!IsDisposed&&IsHandleCreated)BeginInvoke(new Action(()=>{if(host==p){stop();detail.Text="Sharing ended. Check your network and setup.";}p.Dispose();}));
            };
            StartWorker(p);host=p;p.BeginOutputReadLine();phone.Text="Sharing";toggle.Text="Stop sharing";addresses.Enabled=false;
            remember.Enabled=false;detail.Text="Starting sharing...";
        });
        toggle.Click+=(s,e)=>{automatic=false;startSharing();};
        dialog.FormClosing+=(s,e)=>{if(host!=null&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;dialog.Hide();}};
        dialog.FormClosed+=(s,e)=>pairing=null;
        if(automatic){startSharing();return;}
        dialog.Show(this);
    }
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [STAThread] static void Main(string[] args){
        if(args.Length==1&&args[0]=="--refresh-hardware"){RefreshHardware();return;}
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool first;
        using(var locker=new System.Threading.Mutex(true,@"Local\RaphaelSenseiDesktop",out first)){
            if(!first){
                System.Threading.EventWaitHandle signal;
                if(System.Threading.EventWaitHandle.TryOpenExisting(@"Local\RaphaelSenseiShow",out signal)){
                    using(signal)signal.Set();
                }else MessageBox.Show(Brand+" is already open.");
                return;
            }
            if(args.Length==1&&args[0]=="--updated")MessageBox.Show("Raphael Sensei has been updated.",Brand);
            if(args.Length==2&&args[0]=="--update-failed")MessageBox.Show("Update failed. "+args[1],Brand);
            Safe(()=>{
                try{
                    StartWorkers();
                    Safe(RefreshHardware);
                    using(var shelf=new Shelf()){
                        using(var wake=new System.Threading.EventWaitHandle(false,System.Threading.EventResetMode.AutoReset,@"Local\RaphaelSenseiShow")){
                            var listener=System.Threading.ThreadPool.RegisterWaitForSingleObject(wake,(o,t)=>{
                                try{shelf.BeginInvoke(new Action(shelf.RestoreLibrary));}catch(InvalidOperationException){}
                            },null,-1,false);
                            try{Application.Run(shelf);}finally{listener.Unregister(null);}
                        }
                    }
                }finally{if(workers!=IntPtr.Zero)CloseHandle(workers);}
            });
        }
    }
}
