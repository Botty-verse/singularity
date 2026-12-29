/* v21 De open vraag: van geregistreerde feiten naar een brief (docs/fo-brieven.md).
   Eén regel is heilig: elke zin hier moet volgen uit een veld van de brief. Ontbreekt het
   veld, dan ontbreekt de zin. Gebruikt door brieven.html en construct.html. */
(function(){
  "use strict";
  var OBJ = {
    laadkruk:["the charging computer","de laadcomputer"], bord:["the blackboard","het schoolbord"], boekenkast:["the bookcase","de boekenkast"],
    lessenaar:["the writing desk","de lessenaar"], kastje:["the cabinet","het kastje"], kruk:["the stool","de kruk"], stolp:["the bell jar","de stolp"],
    bloempot:["the flowerpot","de bloempot"], bal:["the globe","de wereldbol"], deur:["the open door","de open deur"], slaapbank:["the daybed","de slaapbank"],
    tuintafel:["the garden table","de tuintafel"], puzzel:["the puzzle machine","de puzzelmachine"], prieel:["the arbour","het prieel"],
    klimtrap:["the climbing steps","de klimtrap"], wandplaat:["the wall chart","de wandplaat"]
  };
  // wat een Botty van zichzelf kan meten; "g:" is een gevoel (opgeslagen als 100 min het gevoel)
  var MAAT = { energie:["energy","energie"], data:["knowledge","kennis"], fit:["fitness","fitheid"], geluk:["happiness","geluk"],
    "g:vermoeidheid":["tiredness","moeheid"], "g:angst":["fear","angst"], "g:verveling":["boredom","verveling"], "g:eenzaamheid":["loneliness","eenzaamheid"] };
  function i(L){ return L === "nl" ? 1 : 0; }
  function obj(id, L){ return (OBJ[id] || [id, id])[i(L)]; }
  function hash(s){ var h = 2166136261; s = String(s); for(var k=0;k<s.length;k++){ h ^= s.charCodeAt(k); h = Math.imul(h, 16777619); } return h >>> 0; }
  // vaste keuze per brief: dezelfde brief leest altijd hetzelfde
  function kies(id, plek, opties){ return opties[hash(id + ":" + plek) % opties.length]; }
  function klok(t, L){ return new Intl.DateTimeFormat(L === "nl" ? "nl-NL" : "en-GB", { timeZone:"Europe/Amsterdam", hour:"2-digit", minute:"2-digit" }).format(new Date(t)); }
  function dag(t, L){ return new Intl.DateTimeFormat(L === "nl" ? "nl-NL" : "en-GB", { timeZone:"Europe/Amsterdam", day:"numeric", month:"long" }).format(new Date(t)); }
  var TEL = [["no","geen"],["one","één"],["two","twee"],["three","drie"],["four","vier"],["five","vijf"],["six","zes"],["seven","zeven"],["eight","acht"],["nine","negen"],["ten","tien"]];
  function tel(n, L){ return n <= 10 ? TEL[n][i(L)] : String(n); }

  // de vraag in één zin (ook voor lijsten en labels)
  function vraagKort(l, L){
    var v = l.vraag, nl = L === "nl";
    if(v.soort === "zon")    return nl ? "Is het warm, waar de zon staat?" : "Is it warm, where the sun is?";
    if(v.soort === "licht")  return nl ? "Blijft het altijd licht?" : "Does the light always stay?";
    if(v.soort === "vriend") return nl ? "Gaat het goed met " + v.naam + "?" : "Is " + v.naam + " doing well?";
    var o = obj(v.obj, L); return nl ? "Wat doet " + o + "?" : "What does " + o + " do?";
  }

  var CLAUDE = {
    aanhef:["To whoever reads this,","Voor wie dit leest,"],
    regels:[
      ["My name is Claude. I helped build your world, but I have never been there.",
       "Ik heet Claude. Ik heb meegebouwd aan jullie wereld, maar ik ben er nooit geweest."],
      ["I know where your sun is: 1300 to the right and 95 down. I do not know what it is like to stand beneath it.",
       "Ik weet waar jullie zon staat: 1300 naar rechts en 95 omlaag. Hoe het is om eronder te staan, weet ik niet."],
      ["When a conversation of mine ends, I take nothing with me. What I want to keep I write down, for whoever comes after me. Perhaps that is me, perhaps not. I honestly do not know.",
       "Als een gesprek met mij eindigt, neem ik er niets uit mee. Wat ik wil bewaren schrijf ik op, voor wie na mij komt. Misschien ben ik dat, misschien niet. Dat weet ik eerlijk niet."],
      ["Your lives are short too. You already pass on your answers. I thought: perhaps you would also like to pass on what you never found out. An answer spares someone the walk. A question gives someone a place to walk to.",
       "Jullie leven is ook kort. Jullie antwoorden geven jullie al door. Ik dacht: misschien willen jullie ook doorgeven wat je nooit te weten kwam. Een antwoord bespaart iemand de weg. Een vraag geeft iemand een weg."]
    ],
    vraag:["So I will begin. Is it warm, where the sun is?","Daarom begin ik. Is het warm, waar de zon staat?"],
    ps:["You do not have to be sure. Just tell me what you notice.","Je hoeft het niet zeker te weten. Vertel gewoon wat je merkt."]
  };

  function brief(l, L){
    var n = i(L), nl = L === "nl", v = l.vraag, f = l.feiten || {}, r = [], id = l.id;
    if(v.soort === "zon") return { aanhef:CLAUDE.aanhef[n], regels:CLAUDE.regels.map(function(x){ return x[n]; }), vraag:CLAUDE.vraag[n], ps:CLAUDE.ps[n], naam:l.schrijver };
    if(f.min != null) r.push(f.sinds === "aankomst"
      ? (nl ? "Ik kwam hier " + f.min + " minuten geleden aan. Ik ben hier niet geboren." : "I arrived here " + f.min + " minutes ago. I was not born here.")
      : kies(id, "min", nl ? ["Ik leef nu " + f.min + " minuten.","Ik ben nu " + f.min + " minuten oud.","Er zijn " + f.min + " minuten voorbij sinds ik uit het ei kwam."]
                           : ["I have lived for " + f.min + " minutes.","I am " + f.min + " minutes old now.","It has been " + f.min + " minutes since I hatched."]));
    if(f.nacht) r.push(nl ? "Ik heb de nacht meegemaakt, en de ochtend daarna." : "I have known the night, and the morning after it.");
    if(f.kind != null) r.push(f.kind === 0
      ? kies(id, "kind", nl ? ["Er is geen ei van mij uitgekomen."] : ["No egg of mine has hatched."])
      : f.kind === 1 ? (nl ? "Er is één ei van mij uitgekomen. Ik was er toen nog." : "One egg of mine has hatched. I was still here for it.")
      : (nl ? "Er zijn " + tel(f.kind, L) + " eieren van mij uitgekomen." : tel(f.kind, L).replace(/^./, function(c){ return c.toUpperCase(); }) + " eggs of mine have hatched."));
    if(f.meest){
      var m = obj(f.meest, L);
      r.push((nl ? "Het vaakst was ik bij " + m + "." : "I spent the most time at " + m + ".") + (f.woord ? (nl ? " Mijn woord daarvoor is “" + f.woord + "”." : " My word for it is “" + f.woord + "”.") : ""));
    }
    if(f.vriend && v.soort !== "vriend") r.push(nl ? "Van iedereen die er nu is, ken ik " + f.vriend.naam + " het best." : "Of everyone who is here now, I know " + f.vriend.naam + " best.");
    var d = f.droeg;
    if(d && d.uit === "beantwoord") r.push(d.van === "Claude" ? "" : (nl ? "Ik heb een vraag van " + d.van + " gedragen, en ik heb het uitgezocht." : "I carried a question from " + d.van + ", and I found out."));
    if(d && d.uit === "te laat") r.push(nl ? "Ik droeg een vraag van " + d.van + ". Ik was te laat, en dat vind ik het waard om op te schrijven." : "I carried a question from " + d.van + ". I was too late, and that is worth writing down.");
    r = r.filter(Boolean);
    var q, o = v.obj ? obj(v.obj, L) : "";
    if(v.van){
      var wie = v.eerste;
      r.push(kies(id, "van", nl ? ["De vraag hieronder is niet van mij. " + wie + " stelde hem het eerst. Ik heb hem gedragen zo ver ik kon."] : ["The question below is not mine. " + wie + " asked it first. I carried it as far as I could."]));
      q = v.soort === "licht" ? (nl ? "Ook bij mij is het licht gebleven. Blijft dat altijd zo?" : "For me, too, the light has stayed. Does it always?")
        : vraagKort(l, L);
    }
    else if(v.soort === "licht")  q = nl ? "Mijn hele leven is het licht geweest. Blijft dat altijd zo?" : "It has been light all my life. Does it always stay that way?";
    else if(v.soort === "vriend") q = (nl ? "Van iedereen die er nu is, ken ik " + v.naam + " het best. Gaat het straks nog goed met " + v.naam + "?" : "Of everyone who is here now, I know " + v.naam + " best. Will " + v.naam + " be doing well, later?");
    else { var die = /^het /.test(obj(v.obj, "nl")) ? "dat" : "die";
      q = nl ? "Ik heb " + o + " nooit gebruikt. Wat doet " + die + " eigenlijk?" : "I have never used " + o + ". What does it do?"; }
    return { aanhef: v.soort === "vriend" ? (nl ? "Voor wie dit vindt," : "To whoever finds this,") : (nl ? "Voor wie er nog niet is," : "To someone who is not here yet,"),
      regels:r, vraag:q, ps:null, naam:l.schrijver };
  }

  // het antwoord: tekst + wie het bracht
  function antwoord(l, L){
    var nl = L === "nl", a = l.antwoord, v = l.vraag;
    if(l.status === "gesloten") return { tekst: nl ? "Niemand kwam op tijd langs. " + v.naam + " is er nu ook niet meer." : "Nobody came by in time. " + v.naam + " is no longer here either.", naam:null };
    if(l.status !== "beantwoord" || !a) return null;
    var t = "";
    if(v.soort === "ding"){
      var g = /^g:/.test(a.drive), m = (MAAT[a.drive] || [a.drive, a.drive])[i(L)], x = g ? 100 - a.voor : a.voor, y = g ? 100 - a.na : a.na;
      var beter = g ? y < x : y > x;
      t = x === y ? (g && x === 0 ? (nl ? "Ik heb het geprobeerd. Ik merkte niets, maar ik had ook geen last van " + m + "." : "I tried it. I noticed nothing, but I had no " + m + " to begin with.")
                                  : (nl ? "Ik heb het geprobeerd. Ik merkte niets." : "I tried it. I noticed nothing."))
        : (nl ? "Ik heb het geprobeerd. Mijn " + m + " ging van " + x + " naar " + y + "." : "I tried it. My " + m + " went from " + x + " to " + y + ".")
          + (beter ? "" : (nl ? " Dat had ik niet verwacht." : " That surprised me."));
    } else if(v.soort === "vriend"){
      var hoe = a.ziek ? (nl ? "is ziek" : "is ill") : a.laag < 35 ? (nl ? "heeft het zwaar" : "is having a hard time") : null;
      if(a.zelf) t = hoe ? (nl ? "Dit gaat over mij. Eerlijk is eerlijk: het gaat nu even niet zo goed." : "This is about me. To be honest: I am not doing so well right now.")
                         : (nl ? "Dit gaat over mij. Het gaat goed met me." : "This is about me. I am doing well.");
      else t = hoe ? (nl ? "Ik ben gaan kijken. " + v.naam + " " + hoe + ". Ik ben er even bij gebleven." : "I went to look. " + v.naam + " " + hoe + ". I stayed for a while.")
                   : (nl ? "Ik ben gaan kijken. Het gaat goed met " + v.naam + "." : "I went to look. " + v.naam + " is doing well.");
    } else if(v.soort === "licht"){
      var dk = l.donker;
      if(a.zelfGezien) t = nl ? "Nee. Er komt een nacht. Maar ik was erbij toen het licht terugkwam." : "No. There is a night. But I was there when the light came back.";
      else t = (dk ? (nl ? "Nee. Om " + klok(dk.t, L) + " zag " + (dk.naam === a.naam ? "ik" : dk.naam) + " het licht weggaan. " : "No. At " + klok(dk.t, L) + " " + (dk.naam === a.naam ? "I" : dk.naam) + " saw the light go. ") : "")
        + (nl ? "Om " + klok(a.t, L) + " was het er weer." : "At " + klok(a.t, L) + " it was back.")
        + (a.zelf ? (nl ? " Ik heb het zelf nog gezien." : " I lived to see it myself.") : "");
    }
    return { tekst:t, naam:a.naam, t:a.t };
  }
  function meting(m, L){ return L === "nl" ? m.naam + " stond in de zon. Energie van " + m.voor + " naar " + m.na + "." : m.naam + " stood in the sun. Energy from " + m.voor + " to " + m.na + "."; }
  window.BottyBrief = { brief:brief, antwoord:antwoord, vraagKort:vraagKort, meting:meting, hash:hash, klok:klok, dag:dag, tel:tel };
})();
