import assert from "node:assert/strict";
import { test } from "node:test";
import { isPerson, namesOrganisation } from "../persons.mjs";

const award = (recipient, recipient_country, recipient_id = null, source = "cordis", recipient_type = "company") =>
  isPerson({ source, recipient, recipient_id, recipient_type, recipient_country });

test("company numbers that are personal numbers give people away", () => {
  assert.equal(award("Any Name", "SE", "811218-9876"), true);
  assert.equal(award("Volvo AB", "SE", "556012-5790"), false);
  assert.equal(award("Any Name", "ES", "12345678Z"), true);
  assert.equal(award("Any Name", "ES", "X1234567L"), true);
  assert.equal(award("Dana Automocion", "ES", "A08930711"), false);
});

test("without a number, only a name that shows a business is kept", () => {
  for (const name of ["Muster Norbert Example", "REDACTED DUE TO PII", "Sample Bob", "Q Z Sampleton"]) assert.equal(award(name, "DE"), true, name);
  for (const name of ["ASML NETHERLANDS B.V.", "DUNE S.R.L.", "THOMAS SWAN & CO.LIMITED", "Transport for Greater Manchester", "GN Hearing A/S", "3398722 CANADA INC"])
    assert.equal(award(name, "NL"), false, name);
});

test("a number doesn't make a person a company", () => {
  assert.equal(award("Melissa Q Sample", "CA", "812345678", "proactive-disclosure"), true);
  assert.equal(award("Qwandoor Sampleil", "CA", "812345678", "proactive-disclosure"), true);
  assert.equal(award("Toyota Gatineau", "CA", "812345678", "proactive-disclosure"), false);
  assert.equal(award("GENERAL ATOMICS", "US", "TVRYQ3N3B8H5", "usaspending"), false);
  assert.equal(award("ELECTRICITE DE FRANCE", "FR", "FR03552081317"), false);
});

test("Norway: those the register doesn't know need a company name", () => {
  assert.equal(award("FOTOGRAF KARI NORDMANN", "NO", "999999999", "stotteregisteret", "unknown"), true);
  assert.equal(award("NORDMANN BYGG AS", "NO", "999999999", "stotteregisteret", "unknown"), false);
  assert.equal(award("KARI NORDMANN DESIGN", "NO", "999999999", "stotteregisteret"), false);
});

test("legal forms are recognised with dots, slashes and spaces", () => {
  for (const name of ["Mbryonic S.A.R.L", "Novozymes A/S", "Aideas OÜ", "Itti Sp. z o.o.", "Dafo Aktiebolag", "Orkla ASA"]) assert.equal(namesOrganisation(name), true, name);
});
