import Cocoa
import WebKit
import PDFKit
import UniformTypeIdentifiers

final class Cortex: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let process = Process(), input = Pipe(), output = Pipe()
    var window: NSWindow!
    var web: WKWebView!
    var port = 0
    var quitting = false
    var failed=false
    var ready=false
    let status=NSTextField(labelWithString:"Ouverture du service local…")
    func fail(_ text:String) {
        guard !quitting && !failed else {return}
        failed=true
        status.stringValue=text+"\nFerme cette fenêtre pour quitter CORTEX."
        status.textColor = .systemOrange
        web?.isHidden=true
        try? input.fileHandleForWriting.close()
    }
    func applicationDidFinishLaunching(_ note: Notification) {
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:1160,height:780),styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
        window.isReleasedWhenClosed=false
        window.title="CORTEX Community · 2.2.3"
        window.backgroundColor=NSColor(srgbRed:0.055,green:0.075,blue:0.102,alpha:1)
        let rootView=window.contentView!
        let brand=NSTextField(labelWithString:"CORTEX  COMMUNITY")
        brand.font = .systemFont(ofSize:19,weight:.bold)
        brand.textColor=NSColor(srgbRed:0.59,green:0.90,blue:0.82,alpha:1)
        status.textColor = .white
        status.alignment = .center
        status.maximumNumberOfLines=5
        status.lineBreakMode = .byWordWrapping
        status.font = .systemFont(ofSize:15)
        let stack=NSStackView(views:[brand,status])
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing=18
        stack.translatesAutoresizingMaskIntoConstraints=false
        rootView.addSubview(stack)
        NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo:rootView.centerXAnchor),stack.centerYAnchor.constraint(equalTo:rootView.centerYAnchor),status.widthAnchor.constraint(equalTo:rootView.widthAnchor,multiplier:0.86)])
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        let menu=NSMenu()
        for (name,items) in [("CORTEX",[("Quitter",#selector(NSApplication.terminate(_:)),"q")]),("Édition",[("Annuler",Selector(("undo:")),"z"),("Couper",#selector(NSText.cut(_:)),"x"),("Copier",#selector(NSText.copy(_:)),"c"),("Coller",#selector(NSText.paste(_:)),"v"),("Tout sélectionner",#selector(NSText.selectAll(_:)),"a")])] {
            let sub=NSMenu(title:name)
            for (title,action,key) in items {sub.addItem(withTitle:title,action:action,keyEquivalent:key)}
            menu.addItem(withTitle:name,action:nil,keyEquivalent:"").submenu=sub
        }
        NSApp.mainMenu=menu
        let root=Bundle.main.resourceURL!
        process.executableURL=root.appendingPathComponent("runtime/bin/python3.12")
        process.arguments=["-I","-B","-S",root.appendingPathComponent("app/worker.py").path,"--private"]
        process.environment=["HOME":NSHomeDirectory(),"PATH":"/usr/bin:/bin","TMPDIR":NSTemporaryDirectory(),"LANG":"en_US.UTF-8"]
        process.standardInput=input
        process.standardOutput=output
        process.standardError=FileHandle.nullDevice
        DispatchQueue.main.asyncAfter(deadline:.now()+20){
            if self.port==0 {self.fail("Délai dépassé (20 s) · "+self.status.stringValue)}
        }
        DispatchQueue.global(qos:.userInitiated).async {
            do {try self.process.run()} catch {
                let code=(error as NSError).code
                DispatchQueue.main.async {self.fail("Lancement de Python impossible · code "+String(code))}
                return
            }
            DispatchQueue.main.async {if !self.failed {self.status.stringValue="Initialisation de Python…"}}
            let stream=self.output.fileHandleForReading
            var line=Data()
            while line.count<512 {
                let d=stream.readData(ofLength:1)
                if d.isEmpty {break}
                if d.first != 10 {line.append(d);continue}
                let parts=String(decoding:line,as:UTF8.self).split(separator:" ").map(String.init)
                line.removeAll()
                if parts.count==2 && parts[0]=="STAGE" {
                    let stage=parts[1]
                    DispatchQueue.main.async {if !self.failed {self.status.stringValue="Démarrage du service local · "+stage}}
                    continue
                }
                DispatchQueue.main.async {
                    guard !self.quitting && !self.failed else{return}
                    if parts.first=="FAIL" {
                        self.fail("Échec du service · "+parts.dropFirst().joined(separator:" "))
                        return
                    }
                    guard parts.count==3, parts[0]=="READY", let p=Int(parts[1]), (1...65535).contains(p) else {self.fail("Réponse du service invalide.");return}
                    self.port=p
                    self.status.stringValue="Chargement de l’interface…"
                    DispatchQueue.main.asyncAfter(deadline:.now()+20){if !self.ready {self.fail("L’interface WebKit ne répond pas (20 s).")}}
                    self.show(parts[2])
                }
                self.process.waitUntilExit()
                break
            }
            DispatchQueue.main.async {self.fail("Le service local s’est arrêté. Lance Diagnostic.command pour vérifier l’installation.")}
        }
    }
    func show(_ token:String){
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self,name:"desktop")
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        web.uiDelegate=self
        let view=window.contentView!
        web.frame=view.bounds
        web.autoresizingMask=[.width,.height]
        web.isHidden=true
        view.addSubview(web)
        var request=URLRequest(url:URL(string:"http://127.0.0.1:\(port)/")!)
        request.setValue(token,forHTTPHeaderField:"X-Cortex-Launch")
        web.load(request)
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){fail("Le processus WebKit s’est arrêté.")}
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {true}
    func applicationWillTerminate(_ note:Notification){
        quitting=true
        try? input.fileHandleForWriting.close()
    }
    func webView(_ webView:WKWebView, decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        let u=action.request.url
        decisionHandler(u?.scheme=="http" && u?.host=="127.0.0.1" && u?.port==port && u?.path=="/" && action.request.value(forHTTPHeaderField:"X-Cortex-Launch") != nil ? .allow : .cancel)
    }
    func webView(_ webView:WKWebView,didFailProvisionalNavigation nav:WKNavigation!,withError error:Error){fail("La fenêtre ne peut pas joindre le service local.")}
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){
        let panel=NSOpenPanel()
        panel.allowsMultipleSelection=parameters.allowsMultipleSelection
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }
    func confirm(_ title:String)->Bool{
        let a=NSAlert()
        a.messageText=title
        a.addButton(withTitle:"Continuer")
        a.addButton(withTitle:"Annuler")
        return a.runModal() == .alertFirstButtonReturn
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){completionHandler(confirm(message))}
    func webView(_ webView:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping()->Void){let a=NSAlert();a.messageText=message;a.runModal();completionHandler()}
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){
        let origin=message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame,origin.host=="127.0.0.1",origin.port==port,origin.protocol=="http",
              let d=message.body as? [String:Any],let mode=d["mode"] as? String else{return}
        let text=d["text"] as? String ?? ""
        switch mode {
        case "ready":
            guard !failed else{return}
            ready=true
            web.isHidden=false
            window.makeFirstResponder(web)
        case "copy":
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(text,forType:.string)
        case "save","saveBinary","mobileCert":
            let panel=NSSavePanel()
            panel.nameFieldStringValue=((d["name"] as? String ?? "Export") as NSString).lastPathComponent
            if panel.runModal() == .OK,let url=panel.url,let data=mode=="save" ? text.data(using:.utf8) : Data(base64Encoded:text){
                do {try data.write(to:url,options:.atomic)}catch{NSAlert(error:error).runModal()}
            }
        case "pdf":
            let panel=NSOpenPanel()
            panel.allowedContentTypes=[.pdf]
            var result:[String:Any]=["cancel":true]
            if panel.runModal() == .OK,let url=panel.url {
                if let doc=PDFDocument(url:url),let body=doc.string,body.count<=100000 {
                    result=["name":url.lastPathComponent,"text":body]
                }else{result=["error":"PDF illisible, verrouillé ou supérieur à 100 000 caractères."]}
            }
            if let data=try? JSONSerialization.data(withJSONObject:result){web.evaluateJavaScript("window.cortexPDF('\(data.base64EncodedString())')")}
        case "model":
            guard let action=d["action"] as? String,["file","open","install"].contains(action),let ctx=d["context"] as? Int else{return}
            var command:[String:Any]=["mode":action,"context":ctx,"item":d["item"] as? String ?? ""]
            if action=="file"{
                let panel=NSOpenPanel()
                panel.allowedContentTypes=[UTType(filenameExtension:"gguf") ?? .data]
                guard panel.runModal() == .OK,let url=panel.url else{return}
                command["path"]=url.path
            }
            guard confirm(action=="install" ? "Télécharger le modèle sélectionné depuis Hugging Face et le démarrer sur ce Mac ?" : "Charger le modèle local sélectionné ?") else{return}
            if var bytes=try? JSONSerialization.data(withJSONObject:command){bytes.append(10);try? input.fileHandleForWriting.write(contentsOf:bytes)}
        case "omlx","studio":
            let target=mode=="omlx" ? "oMLX" : "LM Studio"
            NSWorkspace.shared.openApplication(at:URL(fileURLWithPath:"/Applications/"+target+".app"),configuration:.init()){_,error in if let e=error {NSAlert(error:e).runModal()}}
        default:break
        }
    }
}
let app=NSApplication.shared
let delegate=Cortex()
app.delegate=delegate
app.setActivationPolicy(.regular)
app.run()
