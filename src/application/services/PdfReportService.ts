import { AppointmentWithDetails } from "@/src/domain/entities/Appointment";
import { escapeHtml } from "@/src/application/utils/escapeHtml";
import { formatMoney } from "@/src/application/utils/price";
import { format } from "date-fns";
import { es, enUS } from "date-fns/locale";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Alert } from "react-native";

/**
 * The report page as HTML. Kept apart from printing so it can be tested.
 * Every value typed by a person goes through escapeHtml.
 */
export function buildReportHtml(
  appointments: AppointmentWithDetails[],
  title: string,
  t: any,
  language: "en" | "es" = "es",
  freeBillingEnabled: boolean = false,
): string {
  const ts = t.statistics;
  const locale = language === "en" ? enUS : es;
  const dateFormat = language === "en" ? "MM/dd/yy HH:mm" : "dd/MM/yy HH:mm";
  const fullDateFormat = language === "en" ? "MM/dd/yyyy HH:mm" : "dd/MM/yyyy HH:mm";
  
  // Calculate Metrics
  let totalPaid = 0;
  let totalPaidFacturado = 0;
  let totalPaidNoFacturado = 0;
  let totalUnpaid = 0;

  appointments.forEach((appt) => {
    if (appt.status === "cancelled") {
      return;
    }

    if (appt.paymentStatus === "paid") {
      totalPaid += appt.totalPrice;
      if (appt.isFacturado) {
        totalPaidFacturado += appt.totalPrice;
      } else {
        totalPaidNoFacturado += appt.totalPrice;
      }
    } else {
      totalUnpaid += appt.totalPrice;
    }
  });

  const now = new Date();
  const htmlContent = `
    <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no" />
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 20px; color: #333; }
          .header { text-align: center; margin-bottom: 30px; border-bottom: 2px solid #007AFF; padding-bottom: 10px; }
          h1 { color: #007AFF; font-size: 24px; margin-bottom: 5px; }
          h2 { font-size: 16px; color: #8E8E93; text-transform: uppercase; margin-top: 0; }
          
          .metrics-container { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 30px; justify-content: space-between; }
          .metric-card { flex: 1; min-width: 100px; padding: 12px 10px; background-color: #F2F2F7; border-radius: 10px; }
          .metric-title { font-size: 9px; color: #8E8E93; text-transform: uppercase; margin-bottom: 5px; font-weight: bold; height: 20px; }
          .metric-value { font-size: 16px; font-weight: bold; color: #1C1C1E; }
          .metric-income { color: #34C759; }
          .metric-debt { color: #FF3B30; }
          
          table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 10px; }
          th, td { text-align: left; padding: 8px; border-bottom: 1px solid #E5E5EA; }
          th { background-color: #F2F2F7; font-weight: bold; color: #8E8E93; text-transform: uppercase; }
          tr:nth-child(even) { background-color: #FAFAFA; }
          .status-paid { color: #34C759; font-weight: bold; }
          .status-unpaid { color: #FF3B30; font-weight: bold; }
          .status-cancelled { color: #8E8E93; text-decoration: line-through; }
          
          .totals-box { margin-top: 30px; padding: 15px; background-color: #F2F2F7; border-radius: 10px; border-left: 5px solid #007AFF; }
          .total-row { display: flex; justify-content: space-between; margin-bottom: 5px; font-size: 14px; }
          .total-label { font-weight: bold; }
          .grand-total { font-size: 18px; margin-top: 10px; border-top: 1px solid #CCC; padding-top: 10px; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>Simple Manager</h1>
          <h2>${escapeHtml(title)}</h2>
        </div>

        <div class="metrics-container">
          ${freeBillingEnabled ? `
            <div class="metric-card">
              <div class="metric-title">${ts.paidFacturado}</div>
              <div class="metric-value metric-income">$${formatMoney(totalPaidFacturado)}</div>
            </div>
            <div class="metric-card">
              <div class="metric-title">${ts.paidNoFacturado}</div>
              <div class="metric-value" style="color: #007AFF;">$${formatMoney(totalPaidNoFacturado)}</div>
            </div>
            <div class="metric-card">
              <div class="metric-title">${ts.totalPaid}</div>
              <div class="metric-value metric-income" style="border-bottom: 2px solid #34C759;">$${formatMoney(totalPaid)}</div>
            </div>
          ` : `
            <div class="metric-card">
              <div class="metric-title">${ts.totalPaid}</div>
              <div class="metric-value metric-income">$${formatMoney(totalPaid)}</div>
            </div>
          `}
          <div class="metric-card">
            <div class="metric-title">${ts.totalUnpaid}</div>
            <div class="metric-value metric-debt">$${formatMoney(totalUnpaid)}</div>
          </div>
          <div class="metric-card">
            <div class="metric-title">${ts.grandTotal}</div>
            <div class="metric-value" style="color: #007AFF;">$${formatMoney((totalPaid + totalUnpaid))}</div>
          </div>
        </div>

        <table>
          <tr>
            <th>${ts.tableFecha}</th>
            <th>${ts.tableCliente}</th>
            <th>${ts.tableServicios}</th>
            <th>${ts.tableImporte}</th>
            <th>${ts.tableFormaPago}</th>
            <th>${ts.tableFacturado}</th>
            <th>${ts.tablePagoPendiente}</th>
          </tr>
          ${[...appointments]
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
            .map((appt) => {
              const dateStr = format(new Date(appt.date), dateFormat, { locale });
              const isPaid = appt.paymentStatus === "paid";
              
              const methodKey = `method_${appt.paymentMethod?.replace("ó", "o").replace("/", "_").toLowerCase()}`;
              const methodStr = (t.appointments as any)[methodKey] || t.appointments.method_other || appt.paymentMethod || "-";

              return `
              <tr>
                <td>${dateStr}</td>
                <td>${escapeHtml(appt.clientName)}</td>
                <td>${escapeHtml(appt.services.map((s) => s.name).join(", "))}</td>
                <td>$${formatMoney(appt.totalPrice)}</td>
                <td>${escapeHtml(methodStr)}</td>
                <td style="text-align: center;">${appt.isFacturado ? "✓" : "✗"}</td>
                <td class="${isPaid ? "status-paid" : "status-unpaid"}">
                  ${isPaid ? "-" : `$${formatMoney(appt.totalPrice)}`}
                </td>
              </tr>
            `;
            })
            .join("")}
        </table>
        
        <div class="totals-box">
          ${freeBillingEnabled ? `
            <div class="total-row">
              <span class="total-label">${ts.paidFacturado}:</span>
              <span style="color: #34C759;">$${formatMoney(totalPaidFacturado)}</span>
            </div>
            <div class="total-row">
              <span class="total-label">${ts.paidNoFacturado}:</span>
              <span style="color: #007AFF;">$${formatMoney(totalPaidNoFacturado)}</span>
            </div>
            <div class="total-row" style="border-top: 1px dotted #CCC; margin-top: 5px; padding-top: 5px;">
              <span class="total-label">${ts.totalPaid}:</span>
              <span style="color: #34C759;">$${formatMoney(totalPaid)}</span>
            </div>
          ` : `
            <div class="total-row">
              <span class="total-label">${ts.totalPaid}:</span>
              <span style="color: #34C759;">$${formatMoney(totalPaid)}</span>
            </div>
          `}
          <div class="total-row">
            <span class="total-label">${ts.totalUnpaid}:</span>
            <span style="color: #FF3B30;">$${formatMoney(totalUnpaid)}</span>
          </div>
          <div class="total-row grand-total">
            <span class="total-label">${ts.grandTotal}:</span>
            <span style="color: #007AFF;">$${formatMoney((totalPaid + totalUnpaid))}</span>
          </div>
        </div>

        <p style="margin-top: 40px; text-align: center; color: #8E8E93; font-size: 10px;">
          ${language === "en" ? "Generated on" : "Generado el"} ${format(now, fullDateFormat)}
        </p>
      </body>
    </html>
  `;

  return htmlContent;
}

export class PdfReportService {
  /**
   * Generates a PDF report for a given list of appointments and opens the share dialog.
   */
  async generateReport(
    appointments: AppointmentWithDetails[],
    title: string,
    t: any,
    language: "en" | "es" = "es",
    freeBillingEnabled: boolean = false
  ): Promise<void> {
    try {
      const htmlContent = buildReportHtml(appointments, title, t, language, freeBillingEnabled);

      const { uri } = await Print.printToFileAsync({
        html: htmlContent,
        base64: false,
      });

      const isSharingAvailable = await Sharing.isAvailableAsync();
      if (isSharingAvailable) {
        await Sharing.shareAsync(uri, {
          mimeType: "application/pdf",
          dialogTitle: title,
          UTI: "com.adobe.pdf",
        });
      } else {
        Alert.alert(t.common.attention, t.backup.sharingUnavailable);
      }
    } catch (error) {
      console.error("PDF generation failed:", error);
      Alert.alert(t.common.error, "Error al generar PDF.");
    }
  }
}
