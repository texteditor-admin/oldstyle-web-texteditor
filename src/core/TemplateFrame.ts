export interface LockedTemplateOptions {
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  headerHeightMm: number;
  footerHeightMm: number;
  displayHeaderOnFirstPage: boolean;
  footerOnlyOnLastPage: boolean;
  pageNumberTemplate: string;
  bodyCss?: string;
  bodyTextIndent?: string;
  bodyTextAlign?: string;
  bodyLineHeight?: string;
  bodyParaSpacing?: string;
}

export interface LockedTemplateSpec {
  id: string;
  name: string;
  enabled: boolean;
  headerHtml: string;
  topHtml: string;
  bottomHtml: string;
  footerHtml: string;
  options: LockedTemplateOptions;
}

export interface OlguTemplateData {
  Logo?: Record<string, string>;
  Kurum?: {
    KurumAdi?: string;
  };
  Belge?: {
    YaziBasligi?: string;
    EbysKurumAdi?: string;
    GizlilikDerecesi?: string;
    OncelikDerecesi?: string;
    Sayi?: string;
    Tarih?: string;
    KonuMetni?: string;
    KonuGittigiYerArasiBoslukSatirlari?: string;
    Muhatap?: string;
    IlgiMetni?: string;
    GittigiYerIcerikArasiBoslukSatirlari?: string;
    IcerikImzaArasiBoslukSatirlari?: string;
    ImzaMetinleri?: string[];
    EkIcerik?: string;
    BoslukluEkIcerik?: string;
    EklerMetni?: string;
    DagitimMetniVarMi?: boolean | string;
    DagitimMetniGeregi?: string;
    DagitimMetniBilgi?: string;
    ArzMetinleri?: string[];
    OlurMetni?: string;
    ParafMetinleri?: string;
    ElektronikImzaliMi?: boolean | string;
    EletronikImzaliMi?: boolean | string;
    KarekodYazdirilacakMi?: boolean | string;
    DogrulamaKodu?: string;
    DogrulamaAdresi?: string;
    KarekodDataUri?: string;
    KurumKepHesabi?: string;
    BilgiAlinacakKisi?: string;
    BilgiAlinacakKisiUnvani?: string;
    BilgiAlinacakKisiTelefonu?: string;
  };
  Birim?: {
    Adres1?: string;
    Adres2?: string;
    TelefonNo1?: string;
    FaksNo?: string;
    EPosta?: string;
    InternetAdresi?: string;
  };
}

export interface OlguTemplatePreset {
  key: string;
  id: string;
  name: string;
  options: LockedTemplateOptions;
  headerTemplate: string;
  bodyTemplate: string;
  footerTemplate: string;
}

const DEFAULT_OLGU_OPTIONS: LockedTemplateOptions = {
  marginTopMm: 5,
  marginBottomMm: 10,
  marginLeftMm: 14.12,
  marginRightMm: 15.12,
  headerHeightMm: 7,
  footerHeightMm: 32,
  displayHeaderOnFirstPage: true,
  footerOnlyOnLastPage: false,
  pageNumberTemplate:
    '<div style="text-align:center;font-size: 67%;">Sayfa <span>{Page}</span>/<span>{PageCount}</span></div>',
  bodyTextIndent: '0',
  bodyTextAlign: 'justify',
  bodyLineHeight: '1.25',
  bodyParaSpacing: '0px'
};

const STANDARD_OLGU_HEADER =
  `<div data-visible="{{Belge.GizlilikDerecesi}}" style="color:red; text-align:center"><span style="font-size:12pt;">{{Belge.GizlilikDerecesi}}</span></div>`;

const STANDARD_OLGU_FOOTER = `<div style="display:flex; flex-direction:column;">
<div data-visible="{{Belge.ElektronikImzaliMi}}" style="text-align: center;font-size:80%;width:100%; color:red;">Bu belge, güvenli elektronik imza ile imzalanmıştır.</div>

<div data-visible="{{Belge.KarekodYazdirilacakMi}}" style="display: flex;">
<div style="width: 50%;font-size:70%;">Doğrulama Kodu: {{Belge.DogrulamaKodu}}</div>

<div style="width: 50%;text-align: right;font-size:70%;">Doğrulama Adresi: {{Belge.DogrulamaAdresi}}</div>
</div>

<div style="border-top: 1px solid black;width:100%;display:flex;padding:3px;font-size:67%;">
<div style="width: 75%;">{{Birim.Adres1}} {{Birim.Adres2}}<br />
<span data-visible="{{Birim.TelefonNo1}}">Telefon No: {{Birim.TelefonNo1}}</span> <span data-visible="{{Birim.FaksNo}}">Faks No: {{Birim.FaksNo}}</span><br />
<span style="white-space: nowrap;"><span data-visible="{{Birim.EPosta}}">E-posta: <span style="color:blue; text-decoration:underline;">{{Birim.EPosta}}</span></span> <span data-visible="{{Birim.InternetAdresi}}">İnternet Adresi: <span style="color:blue; text-decoration:underline; ">{{Birim.InternetAdresi}}</span></span></span><br />
<span data-visible="{{Belge.KurumKepHesabi}}">Kep Adresi: {{Belge.KurumKepHesabi}}</span></div>

<div data-visible="{{Belge.BilgiAlinacakKisi}}" style="width: 80%;text-align:right;">Bilgi için: {{Belge.BilgiAlinacakKisi}}<br />
{{Belge.BilgiAlinacakKisiUnvani}}<br />
<span data-visible="{{Belge.BilgiAlinacakKisiTelefonu}}">Dahili No:</span> {{Belge.BilgiAlinacakKisiTelefonu}}</div>

<div style="width: 20%;">
<div data-visible="{{Belge.KarekodYazdirilacakMi}}"><img height="80" src="{{Belge.KarekodDataUri}}" width="80" /></div>
</div>
</div>

<div style="display:flex;">
<div data-visible="{{Belge.GizlilikDerecesi}}" style="text-align:center; font-size:80%; width:100%; color:red;"><span style="font-size:12pt;">{{Belge.GizlilikDerecesi}}</span></div>
</div>
</div>`;

export const OLGU_TEMPLATE_PRESETS: Record<string, OlguTemplatePreset> = {
  GIDEN: {
    key: 'GIDEN',
    id: '14',
    name: 'Giden Yazı',
    options: {
      ...DEFAULT_OLGU_OPTIONS,
      bodyTextIndent: '0',
      bodyTextAlign: 'justify'
    },
    headerTemplate: STANDARD_OLGU_HEADER,
    footerTemplate: STANDARD_OLGU_FOOTER,
    bodyTemplate: `<div style="display: flex;">
<div style="width: 20%;"><img src="{{Logo['LOGO1']}}" style="height: 5em; min-height: 5em; display: inline-block;" /></div>

<div style="text-align: center; width: 60%;">
<div>T.C.<br />
{{Kurum.KurumAdi}}<br />
{{Belge.YaziBasligi}}</div>
</div>

<div style="width: 20%;">&nbsp;</div>
</div>

<div style="float:right;color: red;">{{Belge.OncelikDerecesi}}</div>

<p>&nbsp;</p>

<div>
<div style="display:inline-block; width:3em;">Sayı</div>

<div style="display:inline-block; width:0.8em;">:</div>

<div style="display:inline;">{{Belge.Sayi}}</div>

<div style="display:inline-block; float:right;">{{Belge.Tarih}}</div>
</div>

<div style="margin-bottom: 2em;">
<div style="display:inline-block; width:3em; vertical-align: top;">Konu</div>

<div style="display:inline-block; width:0.8em; vertical-align: top;">:</div>

<div style="display:inline-block; width: 50%; vertical-align: top; overflow-wrap: break-word;">{{Belge.KonuMetni}}</div>
</div>

<div data-visible="{{Belge.KonuGittigiYerArasiBoslukSatirlari}}">{{Belge.KonuGittigiYerArasiBoslukSatirlari}}</div>

<div style="margin-bottom: 2em; text-transform: capitalize; text-align: center; width:100%;">{{Belge.Muhatap}}</div>

<div data-visible="{{Belge.IlgiMetni}}" style="display: flex; margin-bottom: 1em;">
<div style="display:flex;">
<div style="vertical-align: top; width: 3em; text-align: justify;">İlgi</div>

<div style="vertical-align: top; width: 0.8em; text-align: justify;">:</div>
</div>

<div style="display: inline-block; text-align: justify;">{{Belge.IlgiMetni}}</div>
</div>

<div data-visible="{{Belge.GittigiYerIcerikArasiBoslukSatirlari}}">{{Belge.GittigiYerIcerikArasiBoslukSatirlari}}</div>

<p style="text-align: justify;">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;{{Belge.BoslukluIcerik}}</p>

<div data-visible="{{Belge.IcerikImzaArasiBoslukSatirlari}}">{{Belge.IcerikImzaArasiBoslukSatirlari}}</div>

<div style="display:flex; gap:5px; justify-content:space-between; margin-bottom: 0.5em; white-space: nowrap;">
<div style="text-align:center; width: 50%; white-space: nowrap;"><span data-visible="{{Belge.ImzaMetinleri[1]}}"><span>{{Belge.ImzaMetinleri[1]}}</span></span></div>

<div style="text-align:center; width: 50%; white-space: nowrap;"><span data-visible="{{Belge.ImzaMetinleri[0]}}"><span>{{Belge.ImzaMetinleri[0]}}</span></span></div>
</div>

<div data-visible="{{Belge.EkIcerik}}" data-rye-ek-icerik-slot="true"><span style="font-size:12pt;"><span style="font-family:Times New Roman;">{{Belge.BoslukluEkIcerik}}</span></span></div>

<div data-visible="{{Belge.EklerMetni}}" style="margin-bottom: 1em;">{{Belge.EklerMetni}}</div>

<div data-visible="{{Belge.DagitimMetniVarMi}}">Dağıtım&nbsp;:</div>

<div data-visible="{{Belge.DagitimMetniVarMi}}" style="display: flex;margin-bottom: 1em;">
<div style="width: 50%;">{{Belge.DagitimMetniGeregi}}</div>

<div style="width: 50%;">{{Belge.DagitimMetniBilgi}}</div>
</div>

<div data-visible="{{Belge.OlurMetni}}" style="page-break-inside:avoid;">
<div data-visible="{{Belge.ArzMetinleri[0]}}">
<div style="text-align:center;width: 25%;margin-bottom: 2em;">Uygun görüşle arz ederim.</div>

<div style="text-align:center;width: 25%;">{{Belge.ArzMetinleri[0]}}</div>

<div data-visible="{{Belge.EletronikImzaliMi}}" style="text-align:center;width: 25%;font-weight: bold; font-style:italic;">&nbsp;</div>
</div>

<div data-visible="{{Belge.ArzMetinleri[1]}}">
<div style="text-align: center; width: 25%; margin-bottom: 2em;">Uygun görüşle arz ederim.</div>

<div style="text-align: center; width: 25%;">{{Belge.ArzMetinleri[1]}}</div>

<div data-visible="{{Belge.EletronikImzaliMi}}" style="text-align:center;width: 25%;font-weight: bold; font-style:italic;">&nbsp;</div>
</div>

<div style="margin-bottom: 1em;text-align:center;">GİDEN</div>

<div style="text-align:center;">{{Belge.OlurMetni}}</div>

<div data-visible="{{Belge.EletronikImzaliMi}}" style="text-align: center; font-weight: bold; font-style: italic;">&nbsp;</div>
</div>`
  },
  OLUR: {
    key: 'OLUR',
    id: '10',
    name: 'Olur Yazısı',
    options: {
      ...DEFAULT_OLGU_OPTIONS,
      bodyTextIndent: '3em',
      bodyTextAlign: 'left'
    },
    headerTemplate: STANDARD_OLGU_HEADER,
    footerTemplate: STANDARD_OLGU_FOOTER,
    bodyTemplate: `<div style="display: flex;">
<div style="width: 20%;"><img src="{{Logo['LOGO1']}}" style="height: 5em; min-height: 5em; display: inline-block;" /></div>

<div style="text-align: center; width: 60%;">
<div>T.C.<br />
{{Kurum.KurumAdi}}<br />
{{Belge.YaziBasligi}}</div>
</div>

<div style="width: 20%;">&nbsp;</div>
</div>

<div style="float:right;color: red;">{{Belge.OncelikDerecesi}}</div>

<p>&nbsp;</p>

<div>
<div style="display:inline-block; width:3em;">Sayı</div>

<div style="display:inline-block; width:0.8em;">:</div>

<div style="display:inline;">{{Belge.Sayi}}</div>

<div style="display:inline-block; float:right;">{{Belge.Tarih}}</div>
</div>

<div style="margin-bottom: 2em;">
<div style="display:inline-block; width:3em; vertical-align: top;">Konu</div>

<div style="display:inline-block; width:0.8em; vertical-align: top;">:</div>

<div style="display:inline-block; width: 50%; vertical-align: top; overflow-wrap: break-word;">{{Belge.KonuMetni}}</div>
</div>

<div data-visible="{{Belge.KonuGittigiYerArasiBoslukSatirlari}}">{{Belge.KonuGittigiYerArasiBoslukSatirlari}}</div>

<div style="text-align:center;margin-bottom: 2em;">{{Belge.Muhatap}}</div>

<div data-visible="{{Belge.IlgiMetni}}" style="display: flex; margin-bottom: 1em;">
<div style="display:flex;">
<div style="vertical-align:top;width:3em;">İlgi</div>

<div style="vertical-align:top;width:0.8em;">:</div>
</div>

<div style="display:inline-block">{{Belge.IlgiMetni}}</div>
</div>

<div data-visible="{{Belge.GittigiYerIcerikArasiBoslukSatirlari}}">{{Belge.GittigiYerIcerikArasiBoslukSatirlari}}</div>

<p>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span style="font-size:12pt;"><span style="font-family:Times New Roman;">{{Belge.BoslukluIcerik}}</span></span></p>

<div data-visible="{{Belge.IcerikImzaArasiBoslukSatirlari}}">{{Belge.IcerikImzaArasiBoslukSatirlari}}</div>

<div style="display:flex; gap:5px; justify-content:space-between; margin-top: 0; margin-bottom: 0.5em; white-space: nowrap;">
<div style="text-align:center; width: 33%; white-space: nowrap;"><span data-visible="{{Belge.ImzaMetinleri[2]}}"><span>{{Belge.ImzaMetinleri[2]}}</span></span></div>

<div style="text-align:center; width: 33%; white-space: nowrap;"><span data-visible="{{Belge.ImzaMetinleri[1]}}"><span>{{Belge.ImzaMetinleri[1]}}</span></span></div>

<div style="text-align:center; width: 33%; white-space: nowrap;"><span data-visible="{{Belge.ImzaMetinleri[0]}}"><span>{{Belge.ImzaMetinleri[0]}}</span></span></div>
</div>

<div data-visible="{{Belge.EkIcerik}}" data-rye-ek-icerik-slot="true">{{Belge.BoslukluEkIcerik}}</div>

<div data-visible="{{Belge.EklerMetni}}" style="margin-bottom: 1em;">{{Belge.EklerMetni}}</div>

<div data-visible="{{Belge.DagitimMetniVarMi}}">Dağıtım&nbsp;:</div>

<div data-visible="{{Belge.DagitimMetniVarMi}}" style="display: flex;margin-bottom: 1em;">
<div style="width: 50%;">{{Belge.DagitimMetniGeregi}}</div>

<div style="width: 50%;">{{Belge.DagitimMetniBilgi}}</div>
</div>

<div data-visible="{{Belge.OlurMetni}}" style="page-break-inside:avoid;">
<div data-visible="{{Belge.ArzMetinleri[0]}}">
<div style="text-align:center;width: 25%;margin-bottom: 2em;">Uygun görüşle arz ederim.</div>

<div data-invisible="{{Belge.ElektronikImzaliMi}}" style="text-align:center;width: 25%;">İmza</div>

<div style="text-align:center; display: inline-block; min-width: 25%; white-space: pre-line;">{{Belge.ArzMetinleri[0]}}</div>
</div>

<div data-visible="{{Belge.ArzMetinleri[1]}}">
<div style="text-align: center; width: 25%; margin-bottom: 2em;">Uygun görüşle arz ederim.</div>

<div data-invisible="{{Belge.ElektronikImzaliMi}}" style="text-align:center;width: 25%;">İmza</div>

<div style="text-align:center; display: inline-block; min-width: 25%; white-space: pre-line;">{{Belge.ArzMetinleri[1]}}</div>
</div>

<div style="margin-bottom: 1em;text-align:center;">OLUR</div>

<div style="text-align:center; white-space: nowrap;">{{Belge.OlurMetni}}</div>
</div>`
  },
  MUDURLUK_OLUR: {
    key: 'MUDURLUK_OLUR',
    id: '15',
    name: 'Müdürlük Olur Yazısı',
    options: {
      ...DEFAULT_OLGU_OPTIONS,
      bodyTextIndent: '3em',
      bodyTextAlign: 'left'
    },
    headerTemplate: STANDARD_OLGU_HEADER,
    footerTemplate: STANDARD_OLGU_FOOTER,
    bodyTemplate: `<div style="display: flex;">
<div style="width: 20%;"><img src="{{Logo['LOGO1']}}" style="height: 5em; min-height: 5em; display: inline-block;" /></div>

<div style="text-align: center; width: 60%;">
<div>T.C.<br />
{{Belge.EbysKurumAdi}}<br />
{{Belge.YaziBasligi}}</div>
</div>

<div style="width: 20%; text-align: right;"><img data-visible="{{Logo['LOGO4']}}" src="{{Logo['LOGO4']}}" style="height: 5em;" /></div>
</div>

<div style="float:right;color: red;">{{Belge.OncelikDerecesi}}</div>

<p>&nbsp;</p>

<div>
<div style="display:inline-block; width:3em;">Sayı</div>

<div style="display:inline-block; width:0.8em;">:</div>

<div style="display:inline;">{{Belge.Sayi}}</div>

<div style="display:inline-block; float:right;">{{Belge.Tarih}}</div>
</div>

<div style="margin-bottom: 2em;">
<div style="display:inline-block; width:3em; vertical-align: top;">Konu</div>

<div style="display:inline-block; width:0.8em; vertical-align: top;">:</div>

<div style="display:inline-block; width: 50%; vertical-align: top; overflow-wrap: break-word;">{{Belge.KonuMetni}}</div>
</div>

<div data-visible="{{Belge.KonuGittigiYerArasiBoslukSatirlari}}">{{Belge.KonuGittigiYerArasiBoslukSatirlari}}</div>

<div style="text-align:center;margin-bottom: 2em;">MÜDÜRLÜK MAKAMINA</div>

<div data-visible="{{Belge.IlgiMetni}}" style="display: flex; margin-bottom: 1em;">
<div style="display:flex;">
<div style="vertical-align:top;width:3em;">İlgi</div>

<div style="vertical-align:top;width:0.8em;">:</div>
</div>

<div style="display:inline-block">{{Belge.IlgiMetni}}</div>
</div>

<div data-visible="{{Belge.GittigiYerIcerikArasiBoslukSatirlari}}">{{Belge.GittigiYerIcerikArasiBoslukSatirlari}}</div>

<p>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span style="font-size:12pt;"><span style="font-family:Times New Roman;">{{Belge.BoslukluIcerik}}</span></span></p>

<div data-visible="{{Belge.IcerikImzaArasiBoslukSatirlari}}">{{Belge.IcerikImzaArasiBoslukSatirlari}}</div>

<div style="display:flex; gap:5px; justify-content:space-between; margin-top: 0; margin-bottom: 0.5em; white-space: nowrap;">
<div style="text-align:center; width: 33%; white-space: nowrap;"><span data-visible="{{Belge.ImzaMetinleri[2]}}"><span data-invisible="{{Belge.ElektronikImzaliMi}}">İmza<br /></span><span>{{Belge.ImzaMetinleri[2]}}</span></span></div>

<div style="text-align:center; width: 33%; white-space: nowrap;"><span data-visible="{{Belge.ImzaMetinleri[1]}}"><span data-invisible="{{Belge.ElektronikImzaliMi}}">İmza<br /></span><span>{{Belge.ImzaMetinleri[1]}}</span></span></div>

<div style="text-align:center; width: 33%; white-space: nowrap;"><span data-visible="{{Belge.ImzaMetinleri[0]}}"><span data-invisible="{{Belge.ElektronikImzaliMi}}">İmza<br /></span><span>{{Belge.ImzaMetinleri[0]}}</span></span></div>
</div>

<div data-visible="{{Belge.EkIcerik}}" data-rye-ek-icerik-slot="true"><span style="font-size:12pt;"><span style="font-family:Times New Roman;">{{Belge.BoslukluEkIcerik}}</span></span></div>

<div data-visible="{{Belge.EklerMetni}}" style="margin-bottom: 1em;">{{Belge.EklerMetni}}</div>

<div data-visible="{{Belge.DagitimMetniVarMi}}">Dağıtım&nbsp;:</div>

<div data-visible="{{Belge.DagitimMetniVarMi}}" style="display: flex;margin-bottom: 1em;">
<div style="width: 50%;">{{Belge.DagitimMetniGeregi}}</div>

<div style="width: 50%;">{{Belge.DagitimMetniBilgi}}</div>
</div>

<div data-visible="{{Belge.OlurMetni}}" style="page-break-inside:avoid;">
<div data-visible="{{Belge.ArzMetinleri[0]}}">
<div style="text-align:center;width: 25%;margin-bottom: 2em;">Uygun görüşle arz ederim.</div>

<div data-invisible="{{Belge.ElektronikImzaliMi}}" style="text-align:center;width: 25%;">İmza</div>

<div style="text-align:center; display: inline-block; min-width: 25%; white-space: pre-line;">{{Belge.ArzMetinleri[0]}}</div>
</div>

<div style="margin-bottom: 1em;text-align:center;">OLUR</div>

<div data-invisible="{{Belge.ElektronikImzaliMi}}" style="text-align:center;">İmza</div>

<div style="text-align:center; white-space: nowrap;">{{Belge.OlurMetni}}</div>
</div>

<div data-visible="{{Belge.ParafMetinleri}}" style="margin-top: 4em;">{{Belge.ParafMetinleri}}</div>`
  },
  ILGILI_MAKAMA: {
    key: 'ILGILI_MAKAMA',
    id: '11',
    name: 'İlgili Makama',
    options: {
      ...DEFAULT_OLGU_OPTIONS,
      bodyTextIndent: '3em',
      bodyTextAlign: 'left'
    },
    headerTemplate: STANDARD_OLGU_HEADER,
    footerTemplate: STANDARD_OLGU_FOOTER,
    bodyTemplate: `<div style="display: flex;">
<div style="width: 20%;"><img src="{{Logo['LOGO1']}}" style="height: 5em; min-height: 5em; display: inline-block;" /></div>

<div style="text-align: center; width: 60%;">
<div>T.C.<br />
{{Kurum.KurumAdi}}<br />
{{Belge.YaziBasligi}}</div>
</div>

<div style="width: 20%; text-align: right;"><img data-visible="{{Logo['LOGO4']}}" src="{{Logo['LOGO4']}}" style="height: 5em;" /></div>
</div>

<div style="float:right;color: red;">{{Belge.OncelikDerecesi}}</div>

<p>&nbsp;</p>

<div>
<div style="display:inline-block; width:3em;">Sayı</div>

<div style="display:inline-block; width:0.8em;">:</div>

<div style="display:inline;">{{Belge.Sayi}}</div>

<div style="display:inline-block; float:right;">{{Belge.Tarih}}</div>
</div>

<div style="margin-bottom: 2em;">
<div style="display:inline-block; width:3em; vertical-align: top;">Konu</div>

<div style="display:inline-block; width:0.8em; vertical-align: top;">:</div>

<div style="display:inline-block; width: 50%; vertical-align: top; overflow-wrap: break-word;">{{Belge.KonuMetni}}</div>
</div>

<div data-visible="{{Belge.KonuGittigiYerArasiBoslukSatirlari}}">{{Belge.KonuGittigiYerArasiBoslukSatirlari}}</div>

<div style="text-align:center;margin-bottom: 2em;">İLGİLİ MAKAMA</div>

<div data-visible="{{Belge.IlgiMetni}}" style="display: flex; margin-bottom: 1em;">
<div style="display:flex;">
<div style="vertical-align:top;width:3em;">İlgi</div>

<div style="vertical-align:top;width:0.8em;">:</div>
</div>

<div style="display:inline-block">{{Belge.IlgiMetni}}</div>
</div>

<div data-visible="{{Belge.GittigiYerIcerikArasiBoslukSatirlari}}">{{Belge.GittigiYerIcerikArasiBoslukSatirlari}}</div>

<p>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<span style="font-size:12pt;"><span style="font-family:Times New Roman;">{{Belge.BoslukluIcerik}}</span></span></p>

<div data-visible="{{Belge.IcerikImzaArasiBoslukSatirlari}}">{{Belge.IcerikImzaArasiBoslukSatirlari}}</div>

<div style="display:flex; margin-bottom: 0.5em;">
<div style="text-align: center; width: 50%;"><span data-visible="{{Belge.ImzaMetinleri[1]}}">{{Belge.ImzaMetinleri[1]}}</span></div>

<div style="width: 50%; text-align: center;"><span data-visible="{{Belge.ImzaMetinleri[0]}}">{{Belge.ImzaMetinleri[0]}}</span></div>
</div>

<div data-visible="{{Belge.EklerMetni}}" style="margin-bottom: 1em;">{{Belge.EklerMetni}}</div>`
  }
};

/**
 * Resolves Olgu placeholder paths such as:
 * - Kurum.KurumAdi
 * - Belge.ImzaMetinleri[0]
 * - Logo['LOGO1']
 */
export function resolveTemplateValue(data: any, expr: string): any {
  if (!data || !expr) return '';
  const cleaned = expr.trim().replace(/^\{\{|\}\}$/g, '').trim();
  const tokens: string[] = [];
  const tokenRegex = /([^.[\]]+)|\[['"]?([^'"\]]+)['"]?\]/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(cleaned)) !== null) {
    const part = match[1] ?? match[2];
    if (part !== undefined && part !== '') {
      tokens.push(part);
    }
  }

  let cur: any = data;
  for (const key of tokens) {
    if (cur === null || cur === undefined) return '';
    cur = cur[key];
  }
  return cur === null || cur === undefined ? '' : cur;
}

function isTruthyTemplateValue(val: any): boolean {
  if (val === null || val === undefined || val === false) return false;
  if (Array.isArray(val)) return val.length > 0;
  const s = String(val).trim();
  if (!s || s === 'false' || s === '0') return false;
  return true;
}

/**
 * Renders Olgu HTML with data-visible / data-invisible conditionals and {{...}} interpolation.
 */
export function renderOlguHtml(rawHtml: string, data: OlguTemplateData): string {
  if (!rawHtml || !rawHtml.trim()) return '';

  if (typeof document !== 'undefined') {
    const tpl = document.createElement('template');
    tpl.innerHTML = rawHtml;
    const temp = tpl.content;

    const visibleEls = Array.from(temp.querySelectorAll('[data-visible]'));
    for (const el of visibleEls) {
      const expr = el.getAttribute('data-visible') || '';
      const val = resolveTemplateValue(data, expr);
      if (!isTruthyTemplateValue(val)) {
        el.remove();
      } else {
        el.removeAttribute('data-visible');
      }
    }

    const invisibleEls = Array.from(temp.querySelectorAll('[data-invisible]'));
    for (const el of invisibleEls) {
      const expr = el.getAttribute('data-invisible') || '';
      const val = resolveTemplateValue(data, expr);
      if (isTruthyTemplateValue(val)) {
        el.remove();
      } else {
        el.removeAttribute('data-invisible');
      }
    }

    // Remove empty <img> tags if Logo src resolved to empty
    const htmlWithTokens = tpl.innerHTML.replace(/\{\{([^}]+)\}\}/g, (_full, expr: string) => {
      const resolved = resolveTemplateValue(data, expr);
      if (resolved === null || resolved === undefined || resolved === false) return '';
      return String(resolved);
    });

    const cleanupTpl = document.createElement('template');
    cleanupTpl.innerHTML = htmlWithTokens;
    cleanupTpl.content.querySelectorAll('img').forEach((img) => {
      const src = img.getAttribute('src');
      if (!src || !src.trim()) {
        img.remove();
      }
    });
    return cleanupTpl.innerHTML;
  }

  return rawHtml.replace(/\{\{([^}]+)\}\}/g, (_full, expr: string) => {
    const resolved = resolveTemplateValue(data, expr);
    return resolved === null || resolved === undefined ? '' : String(resolved);
  });
}

/**
 * Splits an Olgu Body HTML template around {{Belge.BoslukluIcerik}} or {{Belge.Icerik}}.
 */
export function splitOlguBodyTemplate(bodyHtml: string): {
  topTemplate: string;
  bottomTemplate: string;
} {
  if (!bodyHtml) {
    return { topTemplate: '', bottomTemplate: '' };
  }

  const wrappedRegex = /<p\b[^>]*>(?:(?!<\/p>)[\s\S])*?\{\{\s*Belge\.(?:Bosluklu)?Icerik\s*\}\}(?:(?!<\/p>)[\s\S])*?<\/p>/i;
  const wrappedMatch = wrappedRegex.exec(bodyHtml);
  if (wrappedMatch) {
    return {
      topTemplate: bodyHtml.slice(0, wrappedMatch.index).trim(),
      bottomTemplate: bodyHtml.slice(wrappedMatch.index + wrappedMatch[0].length).trim()
    };
  }

  const bareRegex = /\{\{\s*Belge\.(?:Bosluklu)?Icerik\s*\}\}/i;
  const bareMatch = bareRegex.exec(bodyHtml);
  if (bareMatch) {
    return {
      topTemplate: bodyHtml.slice(0, bareMatch.index).trim(),
      bottomTemplate: bodyHtml.slice(bareMatch.index + bareMatch[0].length).trim()
    };
  }

  return { topTemplate: bodyHtml, bottomTemplate: '' };
}

function markEkIcerikSlots(bottomTemplate: string): string {
  if (!bottomTemplate || !/EkIcerik/i.test(bottomTemplate) || typeof document === 'undefined') {
    return bottomTemplate;
  }

  const tpl = document.createElement('template');
  tpl.innerHTML = bottomTemplate;
  let modified = false;

  Array.from(tpl.content.children).forEach((el) => {
    if (/\{\{\s*Belge\.(?:Bosluklu)?EkIcerik\s*\}\}/i.test(el.outerHTML)) {
      if (!el.hasAttribute('data-rye-ek-icerik-slot')) {
        el.setAttribute('data-rye-ek-icerik-slot', 'true');
        modified = true;
      }
      if (/\{\{\s*Belge\.EkIcerik\s*\}\}/i.test(el.innerHTML)) {
        el.innerHTML = el.innerHTML.replace(/\{\{\s*Belge\.EkIcerik\s*\}\}/gi, '{{Belge.BoslukluEkIcerik}}');
        modified = true;
      }
    }
  });

  return modified ? tpl.innerHTML : bottomTemplate;
}

export function parseOlguBodyCss(css?: string): Partial<LockedTemplateOptions> {
  if (!css || !css.trim()) return {};
  const cleaned = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const extractRule = (selector: string): string => {
    const re = new RegExp(`(?:^|[}\\s])${selector}\\s*\\{([^}]*)\\}`, 'gi');
    let acc = '';
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleaned)) !== null) {
      acc += ';' + m[1];
    }
    return acc;
  };
  const readProp = (block: string, prop: string): string | null => {
    const re = new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;!]+)`, 'gi');
    let val: string | null = null;
    let m: RegExpExecArray | null;
    while ((m = re.exec(block)) !== null) {
      val = m[1].trim();
    }
    return val;
  };

  const bodyBlock = extractRule('body');
  const pBlock = extractRule('p');
  if (!bodyBlock && !pBlock) return {};

  const parsed: Partial<LockedTemplateOptions> = {};

  if (pBlock) {
    const pIndent = readProp(pBlock, 'text-indent');
    parsed.bodyTextIndent = pIndent || '0';

    const pMarginBottom = readProp(pBlock, 'margin-bottom');
    const pMargin = readProp(pBlock, 'margin');
    if (pMarginBottom !== null) {
      parsed.bodyParaSpacing = pMarginBottom === '0' ? '0px' : pMarginBottom;
    } else if (pMargin !== null) {
      const parts = pMargin.split(/\s+/).filter(Boolean);
      const bottomVal = parts.length >= 3 ? parts[2] : parts[0] || '0';
      parsed.bodyParaSpacing = bottomVal === '0' ? '0px' : bottomVal;
    }
  }

  const align = readProp(pBlock, 'text-align') || readProp(bodyBlock, 'text-align');
  parsed.bodyTextAlign = align || 'left';

  const lh = readProp(pBlock, 'line-height') || readProp(bodyBlock, 'line-height');
  if (lh) {
    parsed.bodyLineHeight = lh;
  }

  return parsed;
}

export function buildLockedTemplateFromPreset(
  presetKey: string,
  data: OlguTemplateData,
  customServerTemplate?: {
    id?: string;
    name?: string;
    headerHtml?: string;
    bodyHtml?: string;
    footerHtml?: string;
    options?: Partial<LockedTemplateOptions>;
  }
): LockedTemplateSpec {
  const normalizedKey = (presetKey || 'GIDEN').toUpperCase();
  const preset = OLGU_TEMPLATE_PRESETS[normalizedKey] || OLGU_TEMPLATE_PRESETS.GIDEN;

  const headerTpl = customServerTemplate?.headerHtml ?? preset.headerTemplate;
  const bodyTpl = customServerTemplate?.bodyHtml ?? preset.bodyTemplate;
  const footerTpl = customServerTemplate?.footerHtml ?? preset.footerTemplate;
  const cssOptions = parseOlguBodyCss(customServerTemplate?.options?.bodyCss);
  const options: LockedTemplateOptions = {
    ...preset.options,
    ...(customServerTemplate?.options || {}),
    ...cssOptions
  };

  const { topTemplate, bottomTemplate } = splitOlguBodyTemplate(bodyTpl);
  const taggedBottomTemplate = markEkIcerikSlots(bottomTemplate);

  return {
    id: customServerTemplate?.id || preset.id,
    name: customServerTemplate?.name || preset.name,
    enabled: true,
    headerHtml: renderOlguHtml(headerTpl, data),
    topHtml: renderOlguHtml(topTemplate, data),
    bottomHtml: renderOlguHtml(taggedBottomTemplate, data),
    footerHtml: renderOlguHtml(footerTpl, data),
    options
  };
}
