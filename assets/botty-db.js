/*
 * Botty — lichte read-only DB-helper (clientside)
 * ------------------------------------------------------------------
 * Voor pagina's die alléén lezen (geen realtime, geen writes) is de volledige
 * supabase-js bundle onnodig zwaar. Deze helper doet één ding: een PostgREST
 * GET met de publieke anon-key (RLS beschermt de data, net als bij supabase-js).
 *
 *   BottyDB.select("geboorten", {
 *     select: "id,kind_naam,generatie",   // kolommen (default: *)
 *     eq:     { id: "main" },             // gelijkheidsfilters (optioneel)
 *     order:  "id.asc",                   // PostgREST-order (optioneel)
 *     limit:  2000                        // (optioneel)
 *   }).then(function(rows){ ... }).catch(function(err){ ... });
 *
 * Geeft altijd een array terug (ook bij .single-achtig gebruik: pak rows[0]).
 * Klassiek script → laadt na botty-config.js; gebruikt window.BottyConfig.
 */
(function () {
  "use strict";

  function bouwQuery(opts) {
    var p = [];
    if (opts.select) p.push("select=" + encodeURIComponent(opts.select));
    if (opts.eq) {
      for (var k in opts.eq) {
        if (Object.prototype.hasOwnProperty.call(opts.eq, k)) {
          p.push(encodeURIComponent(k) + "=eq." + encodeURIComponent(opts.eq[k]));
        }
      }
    }
    if (opts.order) p.push("order=" + encodeURIComponent(opts.order));
    if (opts.limit != null) p.push("limit=" + encodeURIComponent(opts.limit));
    return p.join("&");
  }

  function select(table, opts) {
    opts = opts || {};
    var C = window.BottyConfig || {};   // lazy: config kan ná dit script laden
    var url = C.SUPABASE_URL + "/rest/v1/" + encodeURIComponent(table) + "?" + bouwQuery(opts);
    return fetch(url, {
      headers: {
        apikey: C.SUPABASE_ANON || "",
        authorization: "Bearer " + (C.SUPABASE_ANON || ""),
        accept: "application/json",
      },
    }).then(function (r) {
      if (!r.ok) throw new Error("BottyDB " + table + " " + r.status);
      return r.json();
    });
  }

  window.BottyDB = { select: select };
})();
