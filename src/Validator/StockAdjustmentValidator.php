<?php
declare(strict_types=1);

namespace App\Validator;

use App\Core\Validator;
use App\Dto\StockAdjustment;

final class StockAdjustmentValidator extends Validator
{
    public function validate(array $input, bool $isCreate): static
    {
        foreach ([['productCodeId', 'Malzeme'], ['date', 'Tarih'], ['quantity', 'Miktar'], ['unit', 'Birim']] as [$f, $label]) {
            if ($isCreate || array_key_exists($f, $input)) {
                $this->required($input, $f, $label);
            }
        }
        $this->positiveInt($input, 'productCodeId', 'Malzeme')
             ->date($input, 'date', 'Tarih')
             ->numeric($input, 'quantity', 'Miktar')
             ->numeric($input, 'systemNet', 'Sistem stogu')
             ->numeric($input, 'counted', 'Sayilan')
             ->inList($input, 'unit', StockAdjustment::UNITS, 'Birim')
             ->maxLength($input, 'note', 255, 'Not');
        return $this;
    }
}
