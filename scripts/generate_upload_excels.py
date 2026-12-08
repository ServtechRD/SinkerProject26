#!/usr/bin/env python3
"""
Excel Test File Generator for SinkerProject26
Generates test Excel files for Sales Forecast (shared template format) and Weekly Schedule uploads.
"""

import os
import sys
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

try:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter
except ImportError:
    print("ERROR: openpyxl is not installed. Please run: pip install openpyxl")
    sys.exit(1)


# Output directory
OUTPUT_DIR = Path("/output")

# Sample product data
PRODUCT_NAMES = [
    "可口可樂", "雪碧", "七喜", "芬達", "美粒果",
    "舒跑", "寶礦力", "黑松沙士", "茶裏王", "純喫茶",
    "統一麥香", "愛之味", "維大力", "蘋果西打", "金車麥根沙士",
    "冬瓜茶", "青草茶", "烏龍茶", "綠茶", "紅茶"
]

CATEGORIES = ["飲料類", "零食類", "日用品", "食品類", "調味品"]
SPECS = ["330ml罐裝", "500ml寶特瓶", "1500ml大瓶", "150g袋裝", "250g盒裝"]
WAREHOUSE_LOCATIONS = ["A區", "B區", "C區", "D區", "E區", "F區"]


def apply_excel_styling(ws):
    """Apply common styling to Excel worksheet."""
    # Bold header row
    for cell in ws[1]:
        cell.font = Font(bold=True)

    # Freeze first row
    ws.freeze_panes = "A2"

    # Auto-adjust column widths
    for column in ws.columns:
        max_length = 0
        column_letter = get_column_letter(column[0].column)
        for cell in column:
            try:
                if cell.value:
                    max_length = max(max_length, len(str(cell.value)))
            except:
                pass
        adjusted_width = min(max_length + 2, 50)
        ws.column_dimensions[column_letter].width = adjusted_width


def generate_product_code(index):
    """Generate product code in format P001, P002, ..., P100."""
    return f"P{index:03d}"


# =============================================================================
# Sales Forecast Excel Generators（v4 R2 共用範本格式）
# 第 1 列「通路：」、第 2 列「預估期間：」、第 3 列表頭、第 4 列起資料；共 11 欄：
# 品號、品名、4 組（YYYY/MM 箱數、YYYY/MM 備註；不適用組為「（不適用）」）、合計箱數
# =============================================================================

FORECAST_CHANNEL = "康達盛通"
GRAY_FILL = PatternFill("solid", fgColor="D9D9D9")


def write_forecast_template(filename, months, rows, period_label):
    """寫出一份新版共用範本。

    months: 期間月份（"YYYY/MM"，1~4 個）
    rows: [(品號, 品名, [(箱數, 備註), ...每個月一組])]
    """
    wb = Workbook()
    ws = wb.active
    ws.title = "Sales Forecast"

    ws.cell(1, 1, f"通路：{FORECAST_CHANNEL}")
    ws.cell(2, 1, f"預估期間：{period_label}")

    headers = ["品號", "品名"]
    for g in range(4):
        label = months[g] if g < len(months) else "（不適用）"
        headers += [f"{label} 箱數", f"{label} 備註"]
    headers.append("合計箱數")
    for c, h in enumerate(headers, start=1):
        cell = ws.cell(3, c, h)
        cell.font = Font(bold=True)
        if 2 + 2 * len(months) < c < len(headers):
            cell.fill = GRAY_FILL

    for r, (code, name, values) in enumerate(rows, start=4):
        ws.cell(r, 1, code)
        ws.cell(r, 2, name)
        for g in range(4):
            qty_col = 3 + 2 * g
            if g < len(values):
                qty, remark = values[g]
                ws.cell(r, qty_col, qty)
                if remark:
                    ws.cell(r, qty_col + 1, remark)
            else:
                ws.cell(r, qty_col).fill = GRAY_FILL
                ws.cell(r, qty_col + 1).fill = GRAY_FILL
        qty_cells = ",".join(f"{get_column_letter(3 + 2 * g)}{r}" for g in range(len(months)))
        ws.cell(r, 11, f"=SUM({qty_cells})")

    ws.freeze_panes = "A4"
    for c in range(1, 12):
        ws.column_dimensions[get_column_letter(c)].width = 16

    filepath = OUTPUT_DIR / filename
    wb.save(filepath)
    print(f"✅ Created: {filepath}")


def forecast_rows(count, month_count):
    """產生 count 列資料，每列有 month_count 個月份的箱數。"""
    rows = []
    for i in range(1, count + 1):
        values = [(float(Decimal(str(100 + i * 25 + m * 10)) + Decimal("0.50")), "") for m in range(month_count)]
        rows.append((generate_product_code(((i - 1) % 100) + 1), PRODUCT_NAMES[i % len(PRODUCT_NAMES)], values))
    return rows


def create_forecast_single_ok():
    """單月（2026/03）正常上傳，10 列。對應 periodRef = M:202603。"""
    write_forecast_template("upload_forecast_single_ok.xlsx", ["2026/03"],
                            forecast_rows(10, 1), "2026-03（單月）")


def create_forecast_period_ok():
    """檔期 4 個月（2026/03–2026/06）正常上傳，10 列。對應 periodRef = P:{檔期 id}。"""
    months = ["2026/03", "2026/04", "2026/05", "2026/06"]
    rows = forecast_rows(10, 4)
    rows[0][2][1] = (rows[0][2][1][0], "急單")  # 第 1 列 4 月帶備註
    write_forecast_template("upload_forecast_period_ok.xlsx", months, rows,
                            "[檔期] 測試檔期（2026/03–2026/06）")


def create_forecast_negative():
    """含負數箱數（預期 400：第 4 列 2026/03 箱數不可為負數）。"""
    rows = forecast_rows(3, 1)
    rows[0] = (rows[0][0], rows[0][1], [(-50.0, "")])
    write_forecast_template("upload_forecast_negative.xlsx", ["2026/03"], rows, "2026-03（單月）")


def create_forecast_month_mismatch():
    """範本月份與所選期間不符（預期 400：範本月份與所選預估期間不符）。
    以 periodRef = M:202603 上傳此檔（檔內為 2026/04）。"""
    write_forecast_template("upload_forecast_month_mismatch.xlsx", ["2026/04"],
                            forecast_rows(3, 1), "2026-04（單月）")


def create_forecast_large_5k():
    """單月 5000 列，效能測試。"""
    write_forecast_template("upload_forecast_large_5k.xlsx", ["2026/03"],
                            forecast_rows(5000, 1), "2026-03（單月）")


def generate_forecast_excels():
    """Generate all sales forecast test Excel files."""
    print("\n📊 Generating Sales Forecast Excel files...")
    create_forecast_single_ok()
    create_forecast_period_ok()
    create_forecast_negative()
    create_forecast_month_mismatch()
    create_forecast_large_5k()


# =============================================================================
# Weekly Schedule Excel Generators
# =============================================================================

def create_schedule_ok():
    """Generate valid weekly schedule Excel with 20 rows."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Weekly Schedule"

    # Header (dynamic order - Chinese names for detection)
    headers = ["需求日期", "品號", "品名", "庫位", "箱數小計"]
    ws.append(headers)

    # Start from Monday 2026-03-02
    start_date = date(2026, 3, 2)  # Monday

    # Generate 20 rows (covering 1 week, multiple products per day)
    for i in range(20):
        day_offset = i % 7
        demand_date = start_date + timedelta(days=day_offset)

        row = [
            demand_date,  # Excel will format as date
            generate_product_code((i % 100) + 1),
            PRODUCT_NAMES[i % len(PRODUCT_NAMES)],
            WAREHOUSE_LOCATIONS[i % len(WAREHOUSE_LOCATIONS)],
            float(Decimal(str(80 + i * 15)) + Decimal("0.75"))
        ]
        ws.append(row)

    # Format date column
    for row in range(2, ws.max_row + 1):
        ws.cell(row, 1).number_format = 'YYYY-MM-DD'

    # Format quantity column
    for row in range(2, ws.max_row + 1):
        ws.cell(row, 5).number_format = '0.00'

    apply_excel_styling(ws)

    filepath = OUTPUT_DIR / "upload_schedule_ok.xlsx"
    wb.save(filepath)
    print(f"✅ Created: {filepath}")


def create_schedule_missing_required():
    """Generate Excel with missing required fields."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Weekly Schedule"

    headers = ["需求日期", "品號", "品名", "庫位", "箱數小計"]
    ws.append(headers)

    base_date = date(2026, 3, 2)

    # Row 1: Missing demand_date
    ws.append([None, generate_product_code(1), PRODUCT_NAMES[0], WAREHOUSE_LOCATIONS[0], 100.50])

    # Row 2: Missing product_code
    ws.append([base_date, "", PRODUCT_NAMES[1], WAREHOUSE_LOCATIONS[1], 100.50])

    # Row 3: Missing product_name
    ws.append([base_date + timedelta(days=1), generate_product_code(3), "", WAREHOUSE_LOCATIONS[2], 100.50])

    # Row 4: Missing warehouse_location
    ws.append([base_date + timedelta(days=2), generate_product_code(4), PRODUCT_NAMES[3], "", 100.50])

    # Row 5: Missing quantity
    ws.append([base_date + timedelta(days=3), generate_product_code(5), PRODUCT_NAMES[4], WAREHOUSE_LOCATIONS[4], None])

    apply_excel_styling(ws)

    filepath = OUTPUT_DIR / "upload_schedule_missing_required.xlsx"
    wb.save(filepath)
    print(f"✅ Created: {filepath}")


def create_schedule_bad_types():
    """Generate Excel with bad data types (invalid dates, negative quantity)."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Weekly Schedule"

    headers = ["需求日期", "品號", "品名", "庫位", "箱數小計"]
    ws.append(headers)

    base_date = date(2026, 3, 2)

    # Row 1: Invalid date (text)
    ws.append(["abc", generate_product_code(1), PRODUCT_NAMES[0], WAREHOUSE_LOCATIONS[0], 100.50])

    # Row 2: Negative quantity (not allowed)
    ws.append([base_date, generate_product_code(2), PRODUCT_NAMES[1], WAREHOUSE_LOCATIONS[1], -50.00])

    # Row 3: Text quantity
    ws.append([base_date + timedelta(days=1), generate_product_code(3), PRODUCT_NAMES[2], WAREHOUSE_LOCATIONS[2], "xyz"])

    # Row 4: Invalid date format
    ws.append(["2026/13/45", generate_product_code(4), PRODUCT_NAMES[3], WAREHOUSE_LOCATIONS[3], 100.00])

    apply_excel_styling(ws)

    filepath = OUTPUT_DIR / "upload_schedule_bad_types.xlsx"
    wb.save(filepath)
    print(f"✅ Created: {filepath}")


def create_schedule_duplicates():
    """Generate Excel with duplicate product+date combinations."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Weekly Schedule"

    headers = ["需求日期", "品號", "品名", "庫位", "箱數小計"]
    ws.append(headers)

    base_date = date(2026, 3, 2)

    # Same product code + date repeated 5 times
    for i in range(5):
        ws.append([
            base_date,
            generate_product_code(1),  # Always P001
            PRODUCT_NAMES[0],
            WAREHOUSE_LOCATIONS[i % len(WAREHOUSE_LOCATIONS)],
            float(100 + i * 10)
        ])

    # Different combinations
    for i in range(5, 10):
        ws.append([
            base_date + timedelta(days=i % 7),
            generate_product_code(i),
            PRODUCT_NAMES[i % len(PRODUCT_NAMES)],
            WAREHOUSE_LOCATIONS[i % len(WAREHOUSE_LOCATIONS)],
            float(100 + i * 10)
        ])

    apply_excel_styling(ws)

    filepath = OUTPUT_DIR / "upload_schedule_duplicates.xlsx"
    wb.save(filepath)
    print(f"✅ Created: {filepath}")


def create_schedule_large_5k():
    """Generate large Excel with 5000 rows for performance testing."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Weekly Schedule"

    headers = ["需求日期", "品號", "品名", "庫位", "箱數小計"]
    ws.append(headers)

    base_date = date(2026, 3, 2)

    # Generate 5000 rows
    for i in range(5000):
        demand_date = base_date + timedelta(days=i % 30)  # Spread over 30 days

        row = [
            demand_date,
            generate_product_code((i % 100) + 1),
            PRODUCT_NAMES[i % len(PRODUCT_NAMES)],
            WAREHOUSE_LOCATIONS[i % len(WAREHOUSE_LOCATIONS)],
            float(Decimal(str(50 + (i % 500))) + Decimal("0.25"))
        ]
        ws.append(row)

    apply_excel_styling(ws)

    filepath = OUTPUT_DIR / "upload_schedule_large_5k.xlsx"
    wb.save(filepath)
    print(f"✅ Created: {filepath} (5000 rows)")


def generate_schedule_excels():
    """Generate all weekly schedule test Excel files."""
    print("\n📅 Generating Weekly Schedule Excel files...")
    create_schedule_ok()
    create_schedule_missing_required()
    create_schedule_bad_types()
    create_schedule_duplicates()
    create_schedule_large_5k()


# =============================================================================
# Main
# =============================================================================

def main():
    """Main entry point."""
    print("=" * 60)
    print("Excel Test File Generator for SinkerProject26")
    print("=" * 60)

    # Create output directory if it doesn't exist
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    # Generate all test files
    generate_forecast_excels()
    generate_schedule_excels()

    print("\n" + "=" * 60)
    print("✅ All test Excel files generated successfully!")
    print(f"📁 Output directory: {OUTPUT_DIR}")
    print("=" * 60)

    # List generated files
    files = sorted(OUTPUT_DIR.glob("*.xlsx"))
    print(f"\n📋 Generated {len(files)} files:")
    for f in files:
        size_kb = f.stat().st_size / 1024
        print(f"  - {f.name} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
