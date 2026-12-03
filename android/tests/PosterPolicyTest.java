package io.github.aganunu.watchlistnative;
public final class PosterPolicyTest {
    private static int n;
    private static void test(String name,boolean pass){if(!pass)throw new AssertionError(name);n++;System.out.println("PASS "+name);}
    public static void main(String[] args){
        String url="https://image.tmdb.org/t/p/w500/abc_123.jpg";
        test("public poster",PosterPolicy.allowed("GET",url));
        test("original artwork",PosterPolicy.allowed("GET",url.replace("w500","original")));
        for(String bad:new String[]{url+"?token=x",url+"#x",url.replace("https","http"),url.replace("image.tmdb.org","image.tmdb.org.evil.test"),url.replace("image.tmdb.org","user@image.tmdb.org"),url.replace("image.tmdb.org","image.tmdb.org:443"),url.replace("abc_123","%2e%2e/a"),url.replace(".jpg",".svg"),url.replace("w500","bad")})test("reject "+bad,!PosterPolicy.allowed("GET",bad));
        test("no POST",!PosterPolicy.allowed("POST",url));
        test("mime normalized",PosterPolicy.mime("IMAGE/JPEG; charset=x").equals("image/jpeg"));
        test("HTML rejected",PosterPolicy.mime("text/html").isEmpty());
        byte[] jpg=new byte[12];jpg[0]=(byte)255;jpg[1]=(byte)216;jpg[2]=(byte)255;
        test("JPEG signature",PosterPolicy.valid("image/jpeg",jpg));test("wrong image signature",!PosterPolicy.valid("image/png",jpg));
        test("oversized bytes rejected",!PosterPolicy.valid("image/jpeg",new byte[PosterPolicy.LIMIT+1]));
        test("short image rejected",!PosterPolicy.valid("image/jpeg",new byte[4]));
        test("no-store",!PosterPolicy.cacheable("public, no-store"));test("private",!PosterPolicy.cacheable("private"));test("no-cache",!PosterPolicy.cacheable("no-cache"));test("public",PosterPolicy.cacheable("public, max-age=60"));
        System.out.println("RESULT: "+n+" checks passed");
    }
}
