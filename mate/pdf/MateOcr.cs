using System;
using System.Collections.Generic;
using System.Text;
using System.Web.Script.Serialization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage;

internal static class MateOcr {
    // Local Windows Runtime OCR. The only input is the editor's rasterized page.
    private static int Main(string[] args) {
        if (args.Length != 1 || !System.IO.Path.IsPathRooted(args[0])) return 2;
        string stage="engine";
        try {
            var engine = OcrEngine.TryCreateFromUserProfileLanguages();
            if (engine == null) return 3;
            stage="file";var file = StorageFile.GetFileFromPathAsync(System.IO.Path.GetFullPath(args[0])).AsTask().GetAwaiter().GetResult();
            using (var stream = file.OpenAsync(FileAccessMode.Read).AsTask().GetAwaiter().GetResult()) {
                stage="decoder";var decoder = BitmapDecoder.CreateAsync(stream).AsTask().GetAwaiter().GetResult();
                stage="bitmap";using (var bitmap = decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Premultiplied).AsTask().GetAwaiter().GetResult()) {
                    stage="recognition";var result = engine.RecognizeAsync(bitmap).AsTask().GetAwaiter().GetResult();
                    var words = new List<object>();
                    foreach (var line in result.Lines) foreach (var word in line.Words) {
                        var r = word.BoundingRect;
                        words.Add(new { text=word.Text, x=r.X, y=r.Y, w=r.Width, h=r.Height });
                    }
                    stage="output";Console.OutputEncoding = new UTF8Encoding(false);
                    Console.Write(new JavaScriptSerializer().Serialize(words));
                }
            }
            return 0;
        } catch (Exception ex) { Console.Error.WriteLine(stage+" "+ex.GetType().Name+" "+ex.HResult.ToString("X8")); return 4; }
    }
}
