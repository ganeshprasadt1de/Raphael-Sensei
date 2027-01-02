using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Linq;

partial class Shelf {
    static bool ValidChapter(string value){
        return System.Text.RegularExpressions.Regex.IsMatch(value,@"\A[0-9]{1,9}(?:\.[0-9]{1,8})?\z");
    }
    static decimal ChapterValue(string value){
        return decimal.Parse(value,System.Globalization.CultureInfo.InvariantCulture);
    }
    static void CorrectReading(Dictionary<string,string> entry,string chapter,string highest){
        if(!ValidChapter(chapter)||!ValidChapter(highest)||ChapterValue(chapter)>ChapterValue(highest))
            throw new ArgumentException("Check the chapter numbers.");
        var file=entry["file"];
        var row=json.Deserialize<Dictionary<string,string>>(File.ReadAllText(file));
        if(row["readAt"]!=entry["readAt"]||row["chapter"]!=entry["chapter"]||row["highest"]!=entry["highest"])
            throw new IOException("Reading progress changed. Check the latest entry and try again.");
        row["chapter"]=chapter;
        row["highest"]=highest;
        row["editedAt"]=DateTime.UtcNow.ToString("o",System.Globalization.CultureInfo.InvariantCulture);
        var temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            File.WriteAllText(temp,json.Serialize(row),new System.Text.UTF8Encoding(false));
            File.Replace(temp,file,null);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
    void EditReading(Dictionary<string,string> entry){
        using(var dialog=new Form{Text="Edit reading progress",ClientSize=new Size(440,238),
            Font=Font,BackColor=BackColor,ForeColor=ink,FormBorderStyle=FormBorderStyle.FixedDialog,
            StartPosition=FormStartPosition.CenterParent,MinimizeBox=false,MaximizeBox=false,ShowInTaskbar=false}){
            var title=new Label{Text=entry["series"],AutoEllipsis=true,UseMnemonic=false};
            title.SetBounds(18,16,404,26);
            var last=new TextBox{AccessibleName="Last read",Text=entry["chapter"],BackColor=surface,ForeColor=ink};
            var high=new TextBox{AccessibleName="Furthest read",Text=entry["highest"],BackColor=surface,ForeColor=ink};
            var note=new Label{ForeColor=muted};
            note.SetBounds(18,134,405,40);
            int y=50;
            foreach(var field in new[]{last,high}){
                var label=new Label{Text=field.AccessibleName};
                label.SetBounds(18,y+3,145,26);field.SetBounds(168,y,250,27);
                dialog.Controls.AddRange(new Control[]{label,field});y+=40;
            }
            var save=ActionButton("Save",true);
            var cancel=ActionButton("Cancel");
            save.AutoSize=cancel.AutoSize=false;
            save.Padding=cancel.Padding=Padding.Empty;
            cancel.DialogResult=DialogResult.Cancel;
            cancel.SetBounds(202,184,102,36);save.SetBounds(316,184,102,36);
            dialog.Controls.AddRange(new Control[]{title,note,cancel,save});
            dialog.AcceptButton=save;dialog.CancelButton=cancel;
            Action validate=()=>{
                bool valid=ValidChapter(last.Text)&&ValidChapter(high.Text);
                save.Enabled=valid&&ChapterValue(high.Text)>=ChapterValue(last.Text);
                note.Text=!valid?"Enter a chapter number such as 12 or 12.5.":!save.Enabled?
                    "Furthest read must be at least the last chapter read.":"The original reading date will stay the same.";
            };
            bool linked=last.Text==high.Text;
            high.TextChanged+=(s,e)=>{if(high.Focused)linked=false;validate();};
            last.TextChanged+=(s,e)=>{if(linked)high.Text=last.Text;validate();};
            save.Click+=(s,e)=>Safe(()=>{CorrectReading(entry,last.Text,high.Text);dialog.DialogResult=DialogResult.OK;});
            validate();dialog.ShowDialog(this);
        }
    }
    static Color muted=Color.FromArgb(78,98,133);
    static Color edge=Color.FromArgb(209,221,240);
    static Color pale=Color.FromArgb(232,241,255);
    readonly Dictionary<string,Bitmap> covers=new Dictionary<string,Bitmap>();
    readonly Panel portrait=new ArtPanel();
    string[] portraits;
    int artIndex;
    Image artwork;
    class ArtPanel : Panel {
        public ArtPanel(){DoubleBuffered=true;ResizeRedraw=true;}
    }
    void ClearCovers(){
        foreach(var b in covers.Values)b.Dispose();
        covers.Clear();
    }
    void SetArt(int index){
        Image next=null;
        if(portraits.Length>0){
            artIndex=(index+portraits.Length)%portraits.Length;
            try{using(var img=Image.FromFile(portraits[artIndex]))next=new Bitmap(img);}
            catch(IOException){}
            catch(ArgumentException){}
            catch(OutOfMemoryException){} // GDI+ also reports invalid image data this way.
        }
        if(next==null){
            using(var stream=typeof(Shelf).Assembly.GetManifestResourceStream("Raphael.jpg"))
            using(var img=Image.FromStream(stream))next=new Bitmap(img);
        }
        if(artwork!=null)artwork.Dispose();
        artwork=next;portrait.Invalidate();
    }
    void PaintArt(object sender,PaintEventArgs e){
        int w=portrait.Width,h=portrait.Height;
        if(w<1||h<1)return;
        var shade=Color.FromArgb(22,35,62);
        var g=e.Graphics;g.Clear(shade);
        g.InterpolationMode=InterpolationMode.HighQualityBicubic;
        if(artwork!=null){
            float scale=Math.Max((float)w/artwork.Width,(float)h/artwork.Height);
            float dw=artwork.Width*scale,dh=artwork.Height*scale;
            g.DrawImage(artwork,(w-dw)*.5f,(h-dh)*.12f,dw,dh);
        }
        var fade=new Rectangle(0,h/2,w,h-h/2);
        using(var brush=new LinearGradientBrush(new Rectangle(0,fade.Y-2,w,fade.Height+4),Color.FromArgb(0,shade),Color.FromArgb(252,shade),90f)){
            brush.Blend=new Blend{Positions=new float[]{0,.35f,.7f,1},Factors=new float[]{0,.28f,.83f,1}};
            g.FillRectangle(brush,fade);
        }
        int unit=Math.Max(18,Math.Min(40,(w-40)/9));
        using(var title=new Font("Georgia",unit,FontStyle.Bold,GraphicsUnit.Pixel))
        using(var small=new Font("Segoe UI",13,FontStyle.Bold,GraphicsUnit.Pixel)){
            g.DrawString(BuildVersion,small,Brushes.White,25,h-29);
            g.DrawString(Brand,title,Brushes.White,22,h-(portraits.Length>1?120:84));
            if(portraits.Length>1)
                g.DrawString((artIndex+1).ToString("00")+"   /   "+portraits.Length.ToString("00"),small,Brushes.White,25,h-56);
        }
    }
    Button Arrow(string text,string name,int offset){
        var b=new Button{Text=text,AccessibleName=name,FlatStyle=FlatStyle.Flat,ForeColor=Color.White,
            BackColor=ink,Font=new Font("Segoe UI",16,FontStyle.Bold,GraphicsUnit.Pixel),Cursor=Cursors.Hand};
        b.FlatAppearance.BorderColor=Color.FromArgb(108,136,182);
        b.Click+=(s,e)=>{SetArt(artIndex+offset);Safe(()=>File.WriteAllText(Path.Combine(root,"art","selection.txt"),artIndex.ToString()));};
        portrait.Controls.Add(b);return b;
    }
    void DrawChapter(object sender,DrawItemEventArgs e){
        if(e.Index<0||e.Index>=chapters.Items.Count)return;
        var c=(Chapter)chapters.Items[e.Index];
        var g=e.Graphics;
        bool active=(e.State&DrawItemState.Selected)!=0;
        var r=e.Bounds;
        using(var brush=new SolidBrush(active?pale:surface))g.FillRectangle(brush,r);
        if(active)using(var brush=new SolidBrush(teal))g.FillRectangle(brush,r.X,r.Y,4,r.Height);
        int height=r.Height-16,width=height*7/10,off=r.Left+16;
        string file=c.Files[0]; Bitmap cover;
        if(!covers.TryGetValue(file,out cover)){
            try{
                using(var stream=File.OpenRead(file))
                using(var original=Image.FromStream(stream)){
                    cover=new Bitmap(width,height);
                    using(var d=Graphics.FromImage(cover)){
                        d.InterpolationMode=InterpolationMode.HighQualityBicubic;
                        float ratio=Math.Max((float)width/original.Width,(float)height/original.Height);
                        d.DrawImage(original,(width-original.Width*ratio)/2,0,original.Width*ratio,original.Height*ratio);
                    }
                    covers[file]=cover;
                }
            }catch(Exception){}
        }
        if(cover!=null)g.DrawImage(cover,off,r.Y+8,width,height);
        int left=off+width+14;
        int split=c.Title.LastIndexOf("    (",StringComparison.Ordinal);
        string title=split<0?c.Title:c.Title.Substring(0,split);
        string mode=split<0?"":c.Title.Substring(split+5).TrimEnd(')');
        var flags=TextFormatFlags.SingleLine|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix|TextFormatFlags.VerticalCenter;
        TextRenderer.DrawText(g,title,chapters.Font,new Rectangle(left,r.Y+8,r.Right-left-50,height/2),ink,flags);
        TextRenderer.DrawText(g,c.Files.Length+(c.Files.Length==1?" page":" pages")+"    ·    "+mode+(String.IsNullOrEmpty(c.Elapsed)?"":"    ·    "+c.Elapsed),
            Font,new Rectangle(left,r.Y+8+height/2,r.Right-left-50,height/2),muted,flags);
        TextRenderer.DrawText(g,"›",chapters.Font,new Rectangle(r.Right-44,r.Y,30,r.Height),dark?muted:teal,flags);
        using(var line=new Pen(edge))g.DrawLine(line,r.X,r.Bottom-1,r.Right,r.Bottom-1);
        if((e.State&DrawItemState.Focus)!=0)e.DrawFocusRectangle();
    }
    Label empty;
    void ShowEmptyState(){
        bool blank=chapters.Items.Count==0;
        empty.Visible=blank;chapters.Visible=!blank;
        read.BackColor=blank?edge:teal;
        read.FlatAppearance.BorderColor=blank?edge:teal;
    }
    void DrawSeries(object sender,DrawItemEventArgs e){
        if(e.Index<0||e.Index>=titles.Items.Count)return;
        var series=(Series)titles.Items[e.Index];
        var r=e.Bounds;
        bool selected=(e.State&DrawItemState.Selected)!=0;
        var g=e.Graphics;
        using(var brush=new SolidBrush(selected?teal:surface))g.FillRectangle(brush,r);
        Bitmap tile;
        if(!tiles.TryGetValue(series.Folder,out tile)){
            tile=new Bitmap(58,80);
            using(var d=Graphics.FromImage(tile)){
                d.Clear(pale);
                d.InterpolationMode=InterpolationMode.HighQualityBicubic;
                if(series.Cover!=null){
                    try{
                        using(var f=new FileStream(series.Cover,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))
                        using(var img=Image.FromStream(f))d.DrawImage(img,0,0,58,80);
                    }catch(IOException){}catch(ArgumentException){}catch(OutOfMemoryException){}
                }else if(artwork!=null)d.DrawImage(artwork,0,0,58,80);
            }
            tiles[series.Folder]=tile;
        }
        g.DrawImage(tile,r.Left+7,r.Top+6);
        TextRenderer.DrawText(g,series.Title,titles.Font,new Rectangle(r.Left+72,r.Top+4,r.Width-79,r.Height-8),
            selected?Color.White:ink,TextFormatFlags.TextBoxControl|TextFormatFlags.WordBreak|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
        if((e.State&DrawItemState.Focus)!=0)e.DrawFocusRectangle();
    }
    static Color surface=Color.White;
    bool dark;
    readonly Button themeButton=ActionButton("Dark");
    Action updateTheme;
    string ThemeFile {get{return Path.Combine(root,"runtime","appearance.txt");}}
    void ToggleTheme(){
        dark=!dark;updateTheme();
        Safe(()=>{Directory.CreateDirectory(Path.GetDirectoryName(ThemeFile));File.WriteAllText(ThemeFile,dark?"dark":"light");});
    }
    void StyleLibrary(){
        SuspendLayout();Padding=Padding.Empty;BackColor=Color.FromArgb(246,249,255);
        Font=new Font("Segoe UI",14,GraphicsUnit.Pixel);MinimumSize=new Size(880,690);
        Size=new Size(Math.Min(1140,Screen.PrimaryScreen.WorkingArea.Width),Math.Min(780,Screen.PrimaryScreen.WorkingArea.Height));
        int index=0;
        var artDir=Path.Combine(root,"art");
        portraits=Directory.Exists(artDir)
            ?Directory.GetFiles(artDir,"portrait*.jpg").OrderBy(p=>SortKey(Path.GetFileName(p))).ToArray()
            :new string[0];
        var path=Path.Combine(root,"art","selection.txt");
        if(File.Exists(path))int.TryParse(File.ReadAllText(path),out index);
        SetArt(index>=0&&index<portraits.Length?index:0);
        portrait.Paint+=PaintArt;
        var prev=Arrow("‹","Previous artwork",-1);var next=Arrow("›","Next artwork",1);
        prev.Visible=next.Visible=portraits.Length>1;
        var head=ActionButton("My library");
        var web=ActionButton("Extension library");
        var history=new Panel{Visible=false};
        var search=new TextBox{AccessibleName="Search series",Font=Font};
        var find=Caption("Search",10);
        var remove=ActionButton("Remove");
        var copy=ActionButton("Copy title");
        var editRead=ActionButton("Edit chapter");
        var rows=new ListBox{IntegralHeight=false,BorderStyle=BorderStyle.None,DrawMode=DrawMode.OwnerDrawFixed,ItemHeight=82,AccessibleName="Completed chapters"};
        var hint=Caption("",10);
        var blank=new Label{TextAlign=ContentAlignment.MiddleCenter};
        history.Controls.AddRange(new Control[]{search,find,remove,copy,editRead,rows,hint,blank});
        var folder=Path.Combine(root,"runtime","extension-library");
        var entries=new List<Dictionary<string,string>>();
        var stamp=DateTime.MinValue;
        Func<Dictionary<string,string>> choice=()=>rows.SelectedItem as Dictionary<string,string>;
        Action filter=()=>{
            var selected=choice();
            rows.BeginUpdate();rows.Items.Clear();
            foreach(var entry in entries)if((entry["series"]+" "+entry["site"]).IndexOf(search.Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0){
                int rowIndex=rows.Items.Add(entry);
                if(selected!=null&&selected["file"]==entry["file"])rows.SelectedIndex=rowIndex;
            }
            if(rows.SelectedIndex<0&&rows.Items.Count>0)rows.SelectedIndex=0;
            rows.EndUpdate();
            editRead.Enabled=copy.Enabled=remove.Enabled=rows.Items.Count>0;
            blank.Visible=rows.Items.Count==0;
            blank.Text=entries.Count>0?"No matching series.":"Turn on Translate tab in your browser.\nRead a chapter from start to finish to save it here.";
            hint.Text=rows.Items.Count+" series   ·   Most recently read first";
        };
        Action reloadHistory=()=>{
            entries.Clear();
            if(Directory.Exists(folder)){
                stamp=Directory.GetLastWriteTimeUtc(folder);
                foreach(var file in Directory.GetFiles(folder,"*.json")){
                    try{
                        var row=json.Deserialize<Dictionary<string,string>>(File.ReadAllText(file));
                        if(row==null||!new[]{"series","site","chapter","highest","readAt"}.All(k=>row.ContainsKey(k)))continue;
                        row["file"]=file;
                        entries.Add(row);
                    }catch(IOException){stamp=DateTime.MinValue;}
                    catch(ArgumentException){}
                    catch(InvalidOperationException){}
                }
            }
            entries.Sort((a,b)=>String.CompareOrdinal(b["readAt"],a["readAt"]));
            filter();
        };
        var bold=new Font("Segoe UI",16,FontStyle.Bold,GraphicsUnit.Pixel);
        rows.DrawItem+=(s,e)=>{
            if(e.Index<0||e.Index>=rows.Items.Count)return;
            var entry=(Dictionary<string,string>)rows.Items[e.Index];
            var r=e.Bounds;
            bool selected=(e.State&DrawItemState.Selected)!=0;
            using(var bg=new SolidBrush(selected?pale:surface))e.Graphics.FillRectangle(bg,r);
            DateTime date;
            var when=DateTime.TryParse(entry["readAt"],out date)?date.ToLocalTime().ToString("dd MMM yyyy, HH:mm"):"";
            var flags=TextFormatFlags.NoPrefix|TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine;
            TextRenderer.DrawText(e.Graphics,entry["series"],bold,new Rectangle(12,r.Top+10,r.Width-24,24),ink,flags);
            var info="Chapter "+entry["chapter"]+(entry["chapter"]==entry["highest"]?"":"   ·   Furthest "+entry["highest"]);
            TextRenderer.DrawText(e.Graphics,info,Font,new Rectangle(12,r.Top+36,r.Width-24,22),ink,flags);
            TextRenderer.DrawText(e.Graphics,entry["site"]+"   ·   "+when,Font,new Rectangle(12,r.Top+56,r.Width-24,22),muted,flags);
            using(var pen=new Pen(edge))e.Graphics.DrawLine(pen,0,r.Bottom-1,r.Right,r.Bottom-1);
        };
        search.TextChanged+=(s,e)=>filter();
        editRead.Click+=(s,e)=>{
            var entry=choice();
            if(entry==null)return;
            Safe(()=>EditReading(entry));
            Safe(reloadHistory);
        };
        rows.DoubleClick+=(s,e)=>editRead.PerformClick();
        copy.Click+=(s,e)=>Safe(()=>{if(choice()!=null)Clipboard.SetText(choice()["series"]);});
        remove.Click+=(s,e)=>Safe(()=>{
            var row=choice();
            if(row!=null&&MessageBox.Show(this,"Remove "+row["series"]+" from your reading history?","Extension library",MessageBoxButtons.YesNo,MessageBoxIcon.Question)==DialogResult.Yes){
                File.Delete(row["file"]);reloadHistory();
            }
        });
        var watch=new Timer{Interval=1500};
        watch.Tick+=(s,e)=>{if(history.Visible&&Directory.GetLastWriteTimeUtc(folder)!=stamp)Safe(reloadHistory);};
        FormClosed+=(s,e)=>{watch.Dispose();bold.Dispose();};
        var series=Caption("Series",10);
        var chapter=Caption("Translated chapters",14);
        var style=Caption("Mode",10);
        style.Font=series.Font=new Font("Segoe UI",14,FontStyle.Bold,GraphicsUnit.Pixel);
        chapter.Font=new Font("Segoe UI",19,FontStyle.Bold,GraphicsUnit.Pixel);
        var details=ActionButton("Activity");
        empty=new Label{Text="Import a chapter to start reading.",ForeColor=muted,BackColor=Color.White,
            TextAlign=ContentAlignment.MiddleCenter};
        var drop=new Panel{BackColor=pale,Cursor=Cursors.Hand,AccessibleName="Choose manga files"};
        drop.Controls.AddRange(new Control[]{add,status});drop.Paint+=(s,e)=>{
            using(var pen=new Pen(Color.FromArgb(116,155,214),1)){
                pen.DashStyle=DashStyle.Dash;
                e.Graphics.DrawRectangle(pen,0,0,drop.Width-1,drop.Height-1);
            }
        };
        drop.Click+=(s,e)=>{if(add.Enabled)add.PerformClick();};
        status.AutoSize=false;status.BackColor=pale;status.ForeColor=muted;
        status.TextAlign=ContentAlignment.MiddleLeft;status.UseMnemonic=false;
        status.Click+=(s,e)=>{if(add.Enabled)add.PerformClick();};status.Cursor=Cursors.Hand;
        log.Visible=false;log.BorderStyle=BorderStyle.None;log.ForeColor=muted;
        log.Font=new Font("Consolas",9);
        titles.Font=new Font("Segoe UI",14,FontStyle.Bold,GraphicsUnit.Pixel);
        titles.AccessibleName="Series";
        titles.BorderStyle=BorderStyle.None;titles.IntegralHeight=false;
        titles.MultiColumn=true;titles.ColumnWidth=190;titles.ItemHeight=92;
        titles.DrawMode=DrawMode.OwnerDrawFixed;titles.DrawItem+=DrawSeries;
        mode.Font=lettering.Font=new Font("Segoe UI",15,GraphicsUnit.Pixel);
        mode.FlatStyle=lettering.FlatStyle=FlatStyle.Flat;
        foreach(var combo in new[]{mode,lettering}){
            combo.DrawMode=DrawMode.OwnerDrawFixed;combo.ItemHeight=22;
            combo.DrawItem+=(s,e)=>{
                if(e.Index<0)return;
                using(var brush=new SolidBrush((e.State&DrawItemState.Selected)!=0?pale:surface))e.Graphics.FillRectangle(brush,e.Bounds);
                TextRenderer.DrawText(e.Graphics,combo.GetItemText(combo.Items[e.Index]),combo.Font,e.Bounds,ink,TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine);
            };
        }
        chapters.DrawMode=DrawMode.OwnerDrawFixed;chapters.ItemHeight=82;chapters.HorizontalScrollbar=false;
        chapters.BorderStyle=BorderStyle.None;chapters.Font=new Font("Segoe UI",16,FontStyle.Bold,GraphicsUnit.Pixel);
        chapters.DrawItem+=DrawChapter;
        foreach(var b in new[]{settingsButton,updates,editNames,create,read,add,input,output,phone,themeButton,sortButton,queueButton,refresh,run,details}){
            b.AutoSize=false;b.Padding=Padding.Empty;b.Cursor=Cursors.Hand;
            b.Font=new Font("Segoe UI",14,FontStyle.Bold,GraphicsUnit.Pixel);
            bool primary=b==read||b==add;
            b.FlatAppearance.BorderColor=primary?teal:edge;b.ForeColor=primary?Color.White:teal;
            b.FlatAppearance.MouseOverBackColor=primary?Color.FromArgb(31,68,145):pale;
        }
        create.Text="+  New series";
        var localLibrary=new Panel();
        localLibrary.Controls.AddRange(new Control[]{settingsButton,updates,editNames,series,style,titles,lettering,mode,drop,
            input,run,chapter,sortButton,queueButton,refresh,chapters,empty,read,output,details,log});
        Controls.AddRange(new Control[]{head,web,create,phone,themeButton,history,localLibrary,portrait});
        dark=File.Exists(ThemeFile)&&File.ReadAllText(ThemeFile)=="dark";
        updateTheme=()=>{
            surface=dark?Color.FromArgb(32,44,66):Color.White;
            ink=dark?Color.FromArgb(232,239,254):Color.FromArgb(22,35,62);
            muted=dark?Color.FromArgb(188,205,232):Color.FromArgb(78,98,133);
            edge=dark?Color.FromArgb(67,87,119):Color.FromArgb(209,221,240);
            pale=dark?Color.FromArgb(43,64,97):Color.FromArgb(232,241,255);
            BackColor=dark?Color.FromArgb(18,27,44):Color.FromArgb(246,249,255);
            ForeColor=head.ForeColor=series.ForeColor=chapter.ForeColor=style.ForeColor=ink;
            titles.BackColor=chapters.BackColor=log.BackColor=mode.BackColor=lettering.BackColor=empty.BackColor=surface;
            mode.ForeColor=lettering.ForeColor=ink;
            status.BackColor=drop.BackColor=pale;status.ForeColor=empty.ForeColor=log.ForeColor=muted;
            themeButton.Text=dark?"Light":"Dark";
            foreach(var b in new[]{settingsButton,updates,editNames,create,read,add,input,output,phone,themeButton,sortButton,queueButton,refresh,run,details}){
                bool primary=b==read||b==add;
                b.BackColor=primary?teal:surface;b.ForeColor=primary?Color.White:(dark?ink:teal);
                b.FlatAppearance.BorderColor=primary?teal:edge;b.FlatAppearance.MouseOverBackColor=primary?Color.FromArgb(31,68,145):pale;
            }
            history.BackColor=BackColor;rows.BackColor=search.BackColor=blank.BackColor=surface;
            find.ForeColor=search.ForeColor=ink;hint.ForeColor=blank.ForeColor=muted;
            foreach(var b in new[]{head,web,copy,editRead,remove}){
                bool active=b==head&&!history.Visible||b==web&&history.Visible;
                b.AutoSize=false;b.Padding=Padding.Empty;b.Cursor=Cursors.Hand;
                b.Font=themeButton.Font;b.BackColor=active?teal:surface;b.ForeColor=active?Color.White:ink;
                b.FlatAppearance.BorderColor=active?teal:edge;b.FlatAppearance.MouseOverBackColor=active?Color.FromArgb(31,68,145):pale;
            }
            ShowEmptyState();Invalidate(true);
        };
        web.Click+=(s,e)=>Safe(()=>{
            localLibrary.Visible=false;history.Visible=true;create.Visible=false;
            reloadHistory();watch.Start();updateTheme();search.Focus();
        });
        head.Click+=(s,e)=>{watch.Stop();history.Visible=false;localLibrary.Visible=true;create.Visible=true;updateTheme();};
        themeButton.Click+=(s,e)=>ToggleTheme();updateTheme();
        Action arrange=()=>{
            int w=ClientSize.Width,h=ClientSize.Height;
            int rail=Math.Min(w-587,Math.Min((int)(h*.69),w*36/100));
            rail=Math.Max(0,rail);
            int pad=w<960?20:32,x=rail+pad,right=w-pad,span=right-x;
            portrait.SetBounds(0,0,rail,h);
            prev.SetBounds(rail-109,h-66,36,36);next.SetBounds(rail-65,h-66,36,36);
            head.SetBounds(x,18,98,36);web.SetBounds(x+102,18,146,36);
            create.SetBounds(right-115,18,115,36);
            int navRight=right-(history.Visible?0:121);
            phone.SetBounds(navRight-75,18,75,36);themeButton.SetBounds(navRight-145,18,64,36);
            history.SetBounds(x,58,span,h-79);
            find.Location=new Point(0,20);search.SetBounds(62,16,span-408,28);
            editRead.SetBounds(span-334,11,123,34);
            copy.SetBounds(span-204,11,101,34);remove.SetBounds(span-96,11,96,34);
            hint.Location=new Point(0,57);rows.SetBounds(0,86,span,history.Height-86);blank.Bounds=rows.Bounds;
            localLibrary.SetBounds(x,56,span,h-56);
            x=0;right=span;
            settingsButton.SetBounds(right-380,0,96,26);
            updates.SetBounds(right-276,0,155,26);
            editNames.SetBounds(right-113,0,113,26);
            series.Location=new Point(x,4);style.Location=new Point(x,154);
            titles.ColumnWidth=Math.Max(174,span/Math.Max(1,span/174));
            titles.SetBounds(x,28,span,112);
            mode.SetBounds(x+57,150,117,30);lettering.SetBounds(x+188,150,171,30);
            drop.SetBounds(x,190,span,72);add.SetBounds(12,14,187,44);
            status.SetBounds(210,3,span-222,66);
            run.SetBounds(right-170,146,170,36);
            chapter.Location=new Point(x,281);sortButton.SetBounds(right-342,276,108,34);queueButton.SetBounds(right-226,276,118,34);refresh.SetBounds(right-100,276,100,34);
            int footer=h-121-(log.Visible?Math.Max(0,Math.Min(92,h-555)):0);
            chapters.SetBounds(x,323,span,Math.Max(82,footer-338));empty.Bounds=chapters.Bounds;
            ShowEmptyState();
            read.SetBounds(x,footer,112,42);output.SetBounds(x+120,footer,139,42);input.SetBounds(x+267,footer,124,42);
            details.SetBounds(right-108,footer,108,42);
            log.SetBounds(x,footer+52,span,Math.Max(25,h-footer-121));
        };
        history.VisibleChanged+=(s,e)=>arrange();
        details.Click+=(s,e)=>{log.Visible=!log.Visible;};
        log.VisibleChanged+=(s,e)=>{details.Text=log.Visible?"Hide log":"Activity";arrange();};
        log.TextChanged+=(s,e)=>{if(!busy&&log.TextLength>0)log.Visible=true;};


        ClientSizeChanged+=(s,e)=>arrange();
        Shown+=(s,e)=>{arrange();updateTheme();};
        FormClosed+=(s,e)=>{foreach(var t in tiles.Values)t.Dispose();ClearCovers();if(artwork!=null)artwork.Dispose();};
        ResumeLayout();arrange();
    }
}

partial class Shelf {
    void ShowSettings(){
        using(var dialog=SettingsDialog())if(dialog.ShowDialog(this)==DialogResult.OK){
            closeToTray=((CheckBox)dialog.Controls["closeToTray"]).Checked;
            CheckCovers();
        }
    }
    Form SettingsDialog(){
        var file=Path.Combine(root,"settings.json");
        Func<Dictionary<string,object>> load=()=>json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
        var stored=load();
        var dialog=new Form{Text=Brand+"   /   Settings",Icon=Icon,Font=Font,BackColor=BackColor,ForeColor=ink,
            ClientSize=new Size(540,580),StartPosition=FormStartPosition.CenterParent,
            FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false};
        Func<string,int,int,int,Button> button=(text,x,y,w)=>{
            var b=ActionButton(text);
            b.AutoSize=false;b.Padding=Padding.Empty;b.SetBounds(x,y,w,36);
            b.FlatAppearance.BorderColor=edge;b.FlatAppearance.MouseOverBackColor=pale;
            dialog.Controls.Add(b);return b;
        };
        var performance=button("Performance",22,18,150);
        var parallel=button("Parallel tasks",180,18,150);
        var browser=button("Extension folder",338,18,180);
        browser.Click+=(sender,args)=>{
            using(var picker=new FolderBrowserDialog{Description="Select the Raphael Sensei folder loaded in Chrome or Brave. This links it for future updates.",ShowNewFolderButton=false}){
                if(picker.ShowDialog(dialog)!=DialogResult.OK)return;
                try{
                    var start=new System.Diagnostics.ProcessStartInfo(Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe"),"lib/extension-update.mjs \""+picker.SelectedPath+"\""){
                        WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardError=true
                    };
                    using(var proc=System.Diagnostics.Process.Start(start)){
                        var error=proc.StandardError.ReadToEnd();
                        proc.WaitForExit();
                        MessageBox.Show(dialog,proc.ExitCode==0?"Folder linked. Finish reading and open the extension once to activate older versions.":error,Brand);
                    }
                }catch(Exception e){MessageBox.Show(dialog,e.Message,Brand);}
            }
        };
        var basic=new Panel{Bounds=new Rectangle(22,66,496,343),BackColor=surface};
        var extra=new Panel{Bounds=basic.Bounds,BackColor=surface};
        dialog.Controls.AddRange(new Control[]{basic,extra});
        Action<bool> select=first=>{
            basic.Visible=first;extra.Visible=!first;
            performance.BackColor=first?teal:surface;
            performance.ForeColor=first?Color.White:ink;
            parallel.BackColor=first?surface:teal;parallel.ForeColor=first?ink:Color.White;
            performance.FlatAppearance.MouseOverBackColor=first?teal:pale;
            parallel.FlatAppearance.MouseOverBackColor=first?pale:teal;
        };
        performance.Click+=(s,e)=>select(true);parallel.Click+=(s,e)=>select(false);select(true);
        var defaults=new List<Action>();
        var saveFields=new List<Action<Dictionary<string,object>>>();
        Action<Control,string,int,int,int,int> label=(panel,text,x,y,w,h)=>{
            panel.Controls.Add(new Label{Text=text,Bounds=new Rectangle(x,y,w,h),ForeColor=ink,TextAlign=ContentAlignment.MiddleLeft});
        };
        Action<Panel,string,string,int,int,int,int,int> number=(panel,key,title,x,y,initial,min,max)=>{
            var n=new NumericUpDown{Name=key,AccessibleName=title,Minimum=min,Maximum=max,BackColor=BackColor,ForeColor=ink};
            n.SetBounds(x,y,94,26);
            var current=stored.ContainsKey(key)&&stored[key]!=null?Convert.ToDecimal(stored[key]):initial;
            n.DecimalPlaces=current==Decimal.Truncate(current)?0:2;
            n.Value=Math.Min(max,Math.Max(min,current));
            panel.Controls.Add(n);
            defaults.Add(()=>n.Value=initial);
            saveFields.Add(data=>{if(n.Value!=current)data[key]=n.Value;});
        };
        string machine="Hardware details appear after the first device check.";
        try{
            var plan=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(root,"runtime","hardware.json")));
            var gpu=plan["gpu"] as Dictionary<string,object>;
            machine=plan["available"]+" CPU threads"+(plan.ContainsKey("ramGiB")?"   /   "+plan["ramGiB"]+" GiB RAM":"")+
                "\n"+(gpu==null?"CPU translation":gpu["name"]+"   /   "+gpu["total"]+" MiB");
        }catch(IOException){}catch(ArgumentException){}
        label(basic,machine,18,6,460,52);
        int row=66;
        Action<string,string> percent=(key,title)=>{
            label(basic,title,18,row,280,25);
            number(basic,key,title,336,row,75,1,100);
            label(basic,"%",440,row,32,25);row+=39;
        };
        percent("threadPercent","CPU threads");
        percent("gpuMemoryPercent","GPU memory budget");
        percent("gpuUsagePercent","NVIDIA GPU usage target");
        label(basic,"Process priority",18,row,210,25);
        var priority=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="Process priority",
            BackColor=BackColor,ForeColor=ink,FlatStyle=FlatStyle.Flat};
        priority.Items.AddRange(new[]{"High","Normal","Background"});
        priority.SetBounds(336,row,140,26);basic.Controls.Add(priority);
        priority.SelectedIndex=stored.ContainsKey("priority")?Array.IndexOf(new[]{"high","normal","background"},stored["priority"] as string):0;
        if(priority.SelectedIndex<0)priority.SelectedIndex=0;
        defaults.Add(()=>priority.SelectedIndex=0);
        int currentPriority=priority.SelectedIndex;
        saveFields.Add(data=>{if(priority.SelectedIndex!=currentPriority)data["priority"]=priority.Text.ToLowerInvariant();});
        label(basic,"The app pauses between tasks when GPU usage exceeds the target. Set 100% to run continuously.",18,209,460,48);
        bool initialNpu=!stored.ContainsKey("npuPortraits")||!object.Equals(stored["npuPortraits"],false);
        var npu=new CheckBox{Name="npuPortraits",Text="Automatically use the NPU when Quality is faster",
            ForeColor=ink,Enabled=false,Bounds=new Rectangle(18,258,466,28)};
        basic.Controls.Add(npu);
        var hint=new Label{Text="Requires an Intel NPU and the optional OpenVINO runtime.",ForeColor=ink,Bounds=new Rectangle(35,288,284,54)};
        basic.Controls.Add(hint);
        var compare=ActionButton("Test five pages");
        compare.AutoSize=false;compare.Padding=Padding.Empty;compare.SetBounds(330,292,146,36);
        compare.Enabled=false;basic.Controls.Add(compare);
        bool measuring=false;
        dialog.FormClosing+=(s,e)=>{if(measuring&&e.CloseReason==CloseReason.UserClosing)e.Cancel=true;};
        compare.Click+=async (sender,ev)=>{
            using(var files=new OpenFileDialog{Multiselect=true,Title="Select five different pages from one chapter",Filter="Manga pages|*.jpg;*.jpeg;*.png;*.webp"}){
                if(files.ShowDialog(dialog)!=DialogResult.OK)return;
                if(files.FileNames.Length!=5){hint.Text="Select five different pages.";return;}
                var args=String.Join(" ",files.FileNames.Select(p=>"\""+p+"\""));
                measuring=true;compare.Enabled=false;npu.Enabled=false;
                var previousAccept=dialog.AcceptButton;
                dialog.AcceptButton=null;
                hint.Text="Comparing Quality locally. This can take several minutes.";
                try{
                    var start=new System.Diagnostics.ProcessStartInfo(Path.Combine(root,@"runtime\node-v24.24.0-win-x64\node.exe"),"lib/schedule.mjs "+args){
                        WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true};
                    var result=await System.Threading.Tasks.Task.Run(()=>{
                        using(var proc=RunWorker(start)){
                            var output=proc.StandardOutput.ReadToEnd().Trim();
                            proc.WaitForExit();
                            return proc.ExitCode==0?output:"";
                        }
                    });
                    hint.Text=result=="NPU"?"Quality can use the NPU for portraits.":result=="STANDARD"?"Quality works best without the NPU.":"Test incomplete. Check free memory and the selected files.";
                }catch(Exception){hint.Text="Could not start the comparison.";}
                finally{measuring=false;compare.Enabled=true;npu.Enabled=true;dialog.AcceptButton=previousAccept;}
            }
        };
        var python=Path.Combine(root,@"runtime\npu\Scripts\python.exe");
        bool available=false,resetNpu=false;
        dialog.Shown+=async (s,e)=>{
            if(!File.Exists(python))return;
            hint.Text="Checking the Intel NPU...";
            available=await System.Threading.Tasks.Task.Run(()=>{
                try{
                    var start=new System.Diagnostics.ProcessStartInfo(python,"-I lib/portraits.py --probe"){
                        WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true};
                    using(var proc=RunWorker(start)){
                        if(!proc.WaitForExit(15000)){proc.Kill();return false;}
                        return proc.ExitCode==0;
                    }
                }catch(System.ComponentModel.Win32Exception){return false;}
                catch(InvalidOperationException){return false;}
            });
            if(dialog.IsDisposed)return;
            npu.Checked=available&&(initialNpu||resetNpu);
            npu.Enabled=available;
            compare.Enabled=available;
            hint.Text=available?"Test when idle. Quality uses the standard path until the NPU wins.":"Intel NPU unavailable. Check the driver and OpenVINO.";
            if(available){
                try{
                    var plan=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(root,@"runtime\portrait-plan.json")));
                    if(plan!=null&&plan.ContainsKey("selected"))hint.Text=object.Equals(plan["selected"],true)?
                        "Last test selected the NPU for Quality portraits.":"Last test selected CPU and GPU for Quality.";
                }catch(IOException){}catch(UnauthorizedAccessException){}catch(ArgumentException){}catch(InvalidOperationException){}
            }
        };
        defaults.Add(()=>{resetNpu=true;npu.Checked=available;});
        saveFields.Add(data=>{
            if(resetNpu)data.Remove("npuPortraits");
            if(available&&npu.Checked!=(resetNpu||initialNpu))data["npuPortraits"]=npu.Checked;
        });
        label(extra,"Minimum free memory for running tasks together",18,6,462,30);
        label(extra,"Task",18,40,210,25);
        label(extra,"RAM (GiB)",262,40,100,25);
        label(extra,"GPU (MiB)",376,40,110,25);
        row=72;
        Action<string,string,int,int> threshold=(key,title,ram,vram)=>{
            label(extra,title,18,row,230,25);
            number(extra,key+"MinRamGiB",title+" RAM in GiB",262,row,ram,2,4096);
            if(vram>0)number(extra,key+"MinVramMiB",title+" GPU memory in MiB",376,row,vram,1,1048576);
            row+=37;
        };
        threshold("fast","Fast translation",8,6000);
        threshold("draft","Quality translation",8,12000);
        threshold("repair","Artwork repair",6,10500);
        threshold("tracking","Character tracking",10,0);
        threshold("dualTracking","Tracking with two workers",12,0);
        label(extra,"Fast translation also needs the RAM listed for artwork repair. Fast checks GPU space within your budget. Quality checks free GPU memory. Lower limits can increase memory pressure.",18,257,462,79);
        bool initialEffects=!stored.ContainsKey("autoEffects")||!object.Equals(stored["autoEffects"],false);
        var translateEffects=new CheckBox{Name="autoEffects",Text="Translate sound effects",
            ForeColor=ink,Checked=initialEffects,Bounds=new Rectangle(22,411,496,30)};
        dialog.Controls.Add(translateEffects);
        defaults.Add(()=>translateEffects.Checked=true);
        saveFields.Add(data=>{
            if(translateEffects.Checked!=initialEffects)data["autoEffects"]=translateEffects.Checked;
        });
        bool initialSearch=stored.ContainsKey("webSearch")&&object.Equals(stored["webSearch"],true);
        var webSearch=new CheckBox{Name="webSearch",Text="Search AniList for covers, titles and names",
            ForeColor=ink,Checked=initialSearch,Bounds=new Rectangle(22,441,496,30)};
        dialog.Controls.Add(webSearch);
        label(dialog,"AniList receives the series title. Results stay on this device.",39,469,478,24);
        defaults.Add(()=>webSearch.Checked=false);
        saveFields.Add(data=>{
            if(webSearch.Checked!=initialSearch)data["webSearch"]=webSearch.Checked;
        });
        var trayOption=new CheckBox{Name="closeToTray",Text="Minimize to the system tray when closing the window",
            ForeColor=ink,Checked=closeToTray,Bounds=new Rectangle(22,493,496,30)};
        dialog.Controls.Add(trayOption);
        defaults.Add(()=>trayOption.Checked=false);
        saveFields.Add(data=>{if(trayOption.Checked!=closeToTray)data["closeToTray"]=trayOption.Checked;});
        var reset=button("Restore defaults",22,526,151);
        reset.Click+=(s,e)=>{foreach(var restore in defaults)restore();};
        var cancel=button("Cancel",314,526,94);
        cancel.DialogResult=DialogResult.Cancel;dialog.CancelButton=cancel;
        var save=button("Save",416,526,102);
        save.BackColor=save.FlatAppearance.MouseOverBackColor=teal;save.ForeColor=Color.White;
        dialog.AcceptButton=save;
        save.Click+=(s,e)=>Safe(()=>{
            if(measuring)return;
            var latest=load();
            var before=json.Serialize(latest);
            foreach(var field in saveFields)field(latest);
            if(Convert.ToDecimal(latest.ContainsKey("dualTrackingMinRamGiB")?latest["dualTrackingMinRamGiB"]:12)<
               Convert.ToDecimal(latest.ContainsKey("trackingMinRamGiB")?latest["trackingMinRamGiB"]:10)){
                select(false);MessageBox.Show(dialog,"Two workers need at least the memory set for one worker.",Brand);return;
            }
            if(before==json.Serialize(latest)){dialog.DialogResult=DialogResult.OK;return;}
            var temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{
                File.WriteAllText(temp,json.Serialize(latest),new System.Text.UTF8Encoding(false));
                File.Replace(temp,file,null);
            }finally{if(File.Exists(temp))File.Delete(temp);}
            dialog.DialogResult=DialogResult.OK;
        });
        return dialog;
    }
}
