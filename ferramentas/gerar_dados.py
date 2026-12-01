"""
Gera os arquivos JSON do painel (pasta public/data/) a partir da planilha dados_cipa.xlsx.

Uso (na pasta do site):
    pip install openpyxl
    python ferramentas/gerar_dados.py

Se a planilha tiver algum erro, nenhum arquivo é alterado e o script mostra a linha com problema.
"""
import json
import sys
from datetime import date, datetime
from pathlib import Path

try:
    from openpyxl import load_workbook
except ImportError:
    sys.exit("Falta a biblioteca openpyxl. Rode: pip install openpyxl")

RAIZ = Path(__file__).resolve().parent.parent
PLANILHA = RAIZ / "ferramentas" / "dados_cipa.xlsx"
SAIDA = RAIZ / "public" / "data"
FOTOS = RAIZ / "public" / "fotos"

SIT_TEMAS = {"Realizado", "Semana atual", "Próximo"}
SIT_FORUM = {"Realizada", "Agendada", "Em planejamento"}
FORMATOS = {"Online", "Presencial"}
ICONES = {"epi", "fod", "bagagem", "ruido", "rampa", "alerta"}

erros = []


def erro(aba, linha, msg):
    erros.append(f"[{aba}] linha {linha}: {msg}")


def linhas(wb, aba, colunas):
    if aba not in wb.sheetnames:
        erros.append(f"[{aba}] aba não encontrada na planilha")
        return []
    ws = wb[aba]
    cab = [str(c.value).strip().upper() if c.value is not None else "" for c in ws[1]]
    faltam = [c for c in colunas if c not in cab]
    if faltam:
        erros.append(f"[{aba}] colunas ausentes: {', '.join(faltam)}")
        return []
    idx = {c: cab.index(c) for c in colunas}
    saida = []
    for n, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        if all(v is None or str(v).strip() == "" for v in row):
            continue
        reg = {}
        for c in colunas:
            v = row[idx[c]] if idx[c] < len(row) else None
            reg[c] = v.strip() if isinstance(v, str) else v
        saida.append((n, reg))
    return saida


def texto(aba, n, reg, campo):
    v = reg[campo]
    if v is None or str(v).strip() == "":
        erro(aba, n, f"{campo} é obrigatório")
        return ""
    return str(v).strip()


def inteiro(aba, n, reg, campo, minimo=0):
    v = reg[campo]
    if v is None or str(v).strip() == "":
        return 0
    try:
        i = int(float(v))
    except (TypeError, ValueError):
        erro(aba, n, f"{campo} deve ser um número inteiro (valor: {v})")
        return 0
    if i < minimo:
        erro(aba, n, f"{campo} não pode ser menor que {minimo}")
    return i


def numero(aba, n, reg, campo, lo, hi):
    v = reg[campo]
    try:
        f = float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        erro(aba, n, f"{campo} deve ser um número (valor: {v})")
        return 0.0
    if not lo <= f <= hi:
        erro(aba, n, f"{campo} fora do intervalo esperado ({lo} a {hi}): {f}")
    return round(f, 4)


def data_iso(aba, n, reg, campo):
    v = reg[campo]
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, str):
        for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
            try:
                return datetime.strptime(v, fmt).date().isoformat()
            except ValueError:
                pass
    erro(aba, n, f"{campo} deve ser uma data (dd/mm/aaaa). Valor: {v}")
    return ""


def opcao(aba, n, reg, campo, validas):
    v = texto(aba, n, reg, campo)
    if v and v not in validas:
        erro(aba, n, f"{campo} '{v}' inválido. Use: {', '.join(sorted(validas))}")
    return v


def main():
    if not PLANILHA.exists():
        sys.exit(f"Planilha não encontrada: {PLANILHA}")
    wb = load_workbook(PLANILHA, data_only=True)

    # BASES
    bases, apelidos = [], set()
    for n, r in linhas(wb, "BASES", ["APELIDO", "CIDADE", "UF", "ELEITOS", "INDICADOS", "DESIGNADOS", "LATITUDE", "LONGITUDE"]):
        ap = texto("BASES", n, r, "APELIDO").upper()
        if ap in apelidos:
            erro("BASES", n, f"APELIDO {ap} repetido")
        apelidos.add(ap)
        uf = texto("BASES", n, r, "UF").upper()
        if uf and len(uf) != 2:
            erro("BASES", n, "UF deve ter 2 letras")
        ele = inteiro("BASES", n, r, "ELEITOS")
        ind = inteiro("BASES", n, r, "INDICADOS")
        des = inteiro("BASES", n, r, "DESIGNADOS")
        comp = ele + ind
        # Regra: base com Compostos não tem Designados; base sem Compostos tem Designados
        if comp > 0 and des != 0:
            erro("BASES", n, f"{ap} tem Compostos ({comp}), então DESIGNADOS deve ser 0")
        if comp == 0 and des < 1:
            erro("BASES", n, f"{ap} não tem Compostos, então DESIGNADOS é obrigatório")
        bases.append({
            "apelido": ap, "cidade": texto("BASES", n, r, "CIDADE"), "uf": uf,
            "Designadas": des, "Compostas": comp, "Eleitas": ele, "Indicadas": ind, "total": comp + des,
            "lat": numero("BASES", n, r, "LATITUDE", -34, 6), "lon": numero("BASES", n, r, "LONGITUDE", -74, -28),
        })

    def base_ok(aba, n, ap):
        ap = (ap or "").strip().upper()
        if ap and ap not in apelidos:
            erro(aba, n, f"BASE {ap} não está cadastrada na aba BASES")
        return ap

    # TEMAS
    temas = []
    for n, r in linhas(wb, "TEMAS", ["SEMANA", "TEMA", "SITUACAO"]):
        temas.append({"semana": data_iso("TEMAS", n, r, "SEMANA"), "tema": texto("TEMAS", n, r, "TEMA"),
                      "situacao": opcao("TEMAS", n, r, "SITUACAO", SIT_TEMAS)})
    temas.sort(key=lambda t: t["semana"])
    if sum(t["situacao"] == "Semana atual" for t in temas) > 1:
        erros.append("[TEMAS] só pode existir um tema com SITUACAO 'Semana atual'")

    # ACOES (uma linha por base e semana)
    acoes = []
    for n, r in linhas(wb, "ACOES", ["SEMANA", "TEMA", "BASE", "ACOES", "FOTOS"]):
        acoes.append({"semana": data_iso("ACOES", n, r, "SEMANA"), "tema": texto("ACOES", n, r, "TEMA"),
                      "apelido": base_ok("ACOES", n, texto("ACOES", n, r, "BASE")),
                      "acoes": inteiro("ACOES", n, r, "ACOES"), "fotos": inteiro("ACOES", n, r, "FOTOS")})

    # FORUM
    forum = []
    for n, r in linhas(wb, "FORUM", ["ID", "DATA", "PAUTA", "FORMATO", "SITUACAO", "BASES_PRESENTES"]):
        forum.append({"id": inteiro("FORUM", n, r, "ID", 1), "data": data_iso("FORUM", n, r, "DATA"),
                      "pauta": texto("FORUM", n, r, "PAUTA"), "formato": opcao("FORUM", n, r, "FORMATO", FORMATOS),
                      "situacao": opcao("FORUM", n, r, "SITUACAO", SIT_FORUM),
                      "bases_presentes": None if r["BASES_PRESENTES"] in (None, "") else inteiro("FORUM", n, r, "BASES_PRESENTES")})
    forum.sort(key=lambda f: f["data"])

    # FOTOS (destaques da galeria)
    fotos = []
    for n, r in linhas(wb, "FOTOS", ["ID", "BASE", "SEMANA", "TEMA", "ARQUIVO", "ICONE"]):
        arq = (r["ARQUIVO"] or "").strip() if isinstance(r["ARQUIVO"], str) else ""
        if arq and not (FOTOS / arq).exists():
            erro("FOTOS", n, f"arquivo {arq} não encontrado na pasta public/fotos/")
        if arq and not arq.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
            erro("FOTOS", n, "ARQUIVO deve ser .jpg, .jpeg, .png ou .webp")
        ico = (r["ICONE"] or "alerta").strip().lower() if isinstance(r["ICONE"], str) else "alerta"
        if ico not in ICONES:
            erro("FOTOS", n, f"ICONE inválido. Use: {', '.join(sorted(ICONES))}")
        reg = {"id": inteiro("FOTOS", n, r, "ID", 1), "apelido": base_ok("FOTOS", n, texto("FOTOS", n, r, "BASE")),
               "tema": texto("FOTOS", n, r, "TEMA"), "semana": data_iso("FOTOS", n, r, "SEMANA"), "icone": ico}
        if arq:
            reg["arquivo"] = arq
        fotos.append(reg)
    fotos.sort(key=lambda f: (f["semana"], f["id"]), reverse=True)

    if erros:
        print("A planilha tem problemas. Nenhum arquivo foi alterado.\n")
        print("\n".join(erros))
        sys.exit(1)

    SAIDA.mkdir(exist_ok=True)
    for nome, dados in [("bases", bases), ("temas", temas), ("acoes", acoes), ("forum", forum), ("fotos", fotos)]:
        (SAIDA / f"{nome}.json").write_text(json.dumps(dados, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Dados gerados em {SAIDA}: {len(bases)} bases, {len(temas)} temas, {len(acoes)} linhas de ações, "
          f"{len(forum)} reuniões, {len(fotos)} fotos.")


if __name__ == "__main__":
    main()
