#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
TESTDATA_DIR="$PROJECT_ROOT/testdata"

echo "🚀 Generating test Excel files..."
echo "📁 Project root: $PROJECT_ROOT"
echo "📁 Output directory: $TESTDATA_DIR"
echo ""

# Create testdata directory if it doesn't exist
mkdir -p "$TESTDATA_DIR"

# Run Python script in Docker
docker run --rm \
    -v "$SCRIPT_DIR:/scripts" \
    -v "$TESTDATA_DIR:/output" \
    python:3.11-slim \
    bash -c "pip install -q openpyxl && python /scripts/generate_upload_excels.py"

echo ""
echo "✅ Test Excel files generated successfully!"
echo "📋 銷售預估上傳樣本（新版共用範本格式，通路：康達盛通）："
echo "   upload_forecast_single_ok.xlsx      單月 2026/03，periodRef=M:202603"
echo "   upload_forecast_period_ok.xlsx      檔期 2026/03–06（4 個月），periodRef=P:{檔期 id}"
echo "   upload_forecast_negative.xlsx       含負數箱數（預期 400）"
echo "   upload_forecast_month_mismatch.xlsx 檔內為 2026/04，以 M:202603 上傳（預期 400 月份不符）"
echo "   upload_forecast_large_5k.xlsx       單月 5000 列效能樣本"
echo "📋 Files:"
ls -lh "$TESTDATA_DIR"/*.xlsx
