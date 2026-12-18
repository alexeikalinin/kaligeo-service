import { Page, Text, View } from "@react-pdf/renderer"
import type { DecisionBrief } from "@/lib/report/decision-brief"
export function BriefPages({ brief }: { brief: DecisionBrief }) {
  return (
    <Page
      size="A4"
      style={{
        padding: 42,
        paddingBottom: 60,
        fontFamily: "PTSans",
        fontSize: 11,
        lineHeight: 1.32,
        color: "#152822",
        backgroundColor: "#FAFBF8",
      }}
    >
      <Text fixed style={{ fontSize: 10, color: "#426556", marginBottom: 15 }}>
        KALIGEO / {brief.label}
      </Text>
      {brief.sections.map(({ id, title, lines }) => (
        <View
          key={id}
          wrap={lines.join("").length>1250}
          style={{
            marginBottom: 9,
            padding: 9,
            backgroundColor: id === "priority" ? "#E8F4CF" : "#FFFFFF",
          }}
        >
          <Text minPresenceAhead={42} style={{ fontFamily: "PTSans-Bold", fontSize: 15, marginBottom: 4 }}>
            {title}
          </Text>
          {lines.map((line, i) => (
            <Text key={i} orphans={2} widows={2} style={{ marginBottom: 4 }}>
              {line.replace(/(\S{42})(?=\S)/gu, "$1\u200b")}
            </Text>
          ))}
        </View>
      ))}
      <Text
        fixed
        style={{ position: "absolute", bottom: 26, left: 42, fontSize: 9, color: "#426556" }}
        render={({ pageNumber, totalPages }) => "KaliGEO     /     " + pageNumber + " из " + totalPages}
      />
    </Page>
  )
}
